// チャットの作業場所を移す関数の組。作業場所が変わる道は、利用者・AI が移すときも、Kickoff が自動で変えるとき（ワークツリーを片付けた・プロジェクトのフォルダを変えた・
// 別のプロジェクトへ移した）も、すべてここを通す。移している間は作業中に数え、中身の手順は moveChats.ts
import { errorMessage } from "@shared/foundation/errors";
import type { Actor } from "@shared/foundation/actors";
import type { ChatEventDataOf } from "@shared/chat/chatEvent";
import type { Chat } from "@shared/chat/types";
import { workplaceMoveNote } from "@shared/workplaceMove/workplaceMoves";
import { moveTargetRefusal } from "@shared/projects/kinds";
import type { ChatRunner } from "@/features/chat/core/index";
import { Conflict, Invalid, NotFound } from "@/foundation/core/errors";
import { KICKOFF_NOTICE_HEAD } from "@/foundation/core/aiTools/lateAnswer";
import { moveChats, placeChat, type WorkplaceMoveDeps, type WorkplaceMoveInput } from "./moveChats";

/**
 * 移す前後の手順（利用者・AI が新しいワークツリーへ移すとき）: before = ワークツリーを作る・変更を持っていく（決まった作業場所などを返す）、
 * confirm = 用意のあと、会話を写し始める直前の最後の確かめ（投げれば移さない）、after = 移せたあとの片付け（持っていった変更の退避を消す・控えとして残す）、
 * undo = 移せなかったときに元へ戻す（before の途中で失敗したときも呼ぶ。どこまで進んだかは手順の側が覚える）。戻しきれなければ、利用者に伝える文を返す。
 * along = 移すのと同じトランザクションで書くもの・committed = 確定した直後、知らせる前に呼ぶもの（どちらも同期だけ）、
 * check = 作業中なら断るか（省けば、利用者が移すときだけ断る。呼ぶ側が、もう作業中として数えているなら false）
 */
export interface WorkplaceMoveSteps {
  before?: () => Promise<Partial<WorkplaceMoveInput>>;
  confirm?: () => void;
  after?: () => Promise<void>;
  undo?: () => Promise<string | null>;
  along?: () => void;
  committed?: () => void;
  check?: boolean;
}

/** ほかのプロジェクトへ移すときに選べるもの */
export interface ProjectMoveOptions {
  /** 親のないチャットを入れる、移す先のプロジェクトのグループ（省く・null ならグループなし。そのプロジェクトのものかは、呼ぶ側が移す前に確かめる） */
  groupId?: number | null;
  /** 移したのが人か AI か（省けば人。上の機能が、誰が移したかを残す） */
  by?: Actor;
  /** 作業中のものがあれば 409 で断る（省けば断る。false = 呼ぶ側が、待ちを挟まずに確かめた） */
  check?: boolean;
  /** 移すのと一緒に、同じトランザクションで書くもの（アーカイブから戻す・ノートを指し直す。同期だけ） */
  along?: () => void;
}

export interface WorkplaceMover {
  /**
   * 1 件の作業場所を、同じプロジェクトの中で移す。利用者が移すときは作業中なら 409。
   * 移している間（会話を写す間）も作業中として数え（chat の withIdleChat。送る準備 move_workplace）、その間の「いま」は預かって、利用者が移したなら済んでから送る。
   * 止まったあとの再開を待っていたら、待つのをやめる（再開の指示を移した先で送らない。止めた送信待ちは止めたまま）
   */
  move(chatId: number, input: WorkplaceMoveInput, steps?: WorkplaceMoveSteps): Promise<Chat>;
  /** 新しいチャットの初めの作業場所を用意して決める（会話も区切りもないので写さない。呼ぶ側が、もう作業中として数えている） */
  placeNewChat(chatId: number, worktreePath: string | null, steps: WorkplaceMoveSteps): Promise<void>;
  /**
   * いくつかのチャットを、ほかのプロジェクトの本体へ一緒に移し、移したあとのチャットを渡した順に返す（子チャットごと・ノートのチャットごと。子孫は呼ぶ側が全員を渡す）。
   * 全員が移るか、1 件も移らないか。移せない先（@shared/projects/kinds の isMoveTargetProject でないもの）は、どこから頼まれても 409。
   * 済むまで全員を作業中に数える（chat の withIdleChats。1 件ずつ数えると、まだ順の来ていないチャットが作業を始める）
   */
  moveToProject(chatIds: readonly number[], projectId: number, opts?: ProjectMoveOptions): Promise<Chat[]>;
}

/** 移せなかった理由と、残したものの文。止める合図で終えたとき（投げるのは Error でなく合図の値 ReservedStop）は、理由は人が知っているので書かない */
const failedText = (e: unknown, leftover: string): string => (e instanceof Error ? `${errorMessage(e)}。${leftover}` : leftover);

export function createMover(deps: WorkplaceMoveDeps & { runner: Pick<ChatRunner, "withIdleChat" | "withIdleChats" | "enterWorkplace" | "requireNoReservation"> }): WorkplaceMover {
  const { runner, store } = deps;
  return {
    async move(chatId, input, steps) {
      let leftover: string | null = null;
      // 片付け中のワークツリーへは移せない。withIdleChat より前に見る（withIdleChat は中身より前に止まったあとの再開の待ちを消し、そのあと会話を写し始めるので、
      // 何も変えないうちに）。会話を写す間に、移す先を片付けられないようにも効く
      const moving = runner.enterWorkplace(input.worktreePath, () =>
        // AI の予約は作業の終わりに移す（作業中として数えたまま呼ぶ）ので、確かめるのは利用者が移すときだけ
        runner.withIdleChat(
          chatId,
          "move_workplace",
          "作業場所の変更",
          async ({ undo }) => {
            // 移す前の用意（新しいワークツリーを作る・変更を持っていく）も作業中として数える間に行い、移せなければ元に戻す
            undo.add(async () => {
              leftover = (await steps?.undo?.()) ?? null;
              // AI の予約を取り消したときはエラーが画面に出ないので、会話にも残す
              if (leftover) store.events.add(chatId, { type: "notice", message: leftover });
            });
            const prepared = { ...input, ...(await steps?.before?.()) };
            steps?.confirm?.();
            const [chat] = await moveChats(deps, [{ chatId, input: prepared }], { along: steps?.along, committed: steps?.committed });
            // 移し終えているので、片付けに失敗しても元へは戻さない
            await steps?.after?.().catch((e: unknown) => console.warn("[workplace-move] 移したあとの片付けに失敗しました", e));
            return chat;
          },
          { check: steps?.check ?? input.reason === "user", forgetRecovery: true, next: () => (input.reason === "user" ? "deliver" : undefined) },
        ),
      );
      return moving.catch((e: unknown) => {
        if (leftover === null || input.reason !== "user") throw e;
        throw new Invalid(failedText(e, leftover));
      });
    },

    placeNewChat: (chatId, worktreePath, steps) =>
      runner.enterWorkplace(worktreePath, async () => {
        try {
          await steps.before?.();
          await placeChat(deps, chatId, worktreePath, steps);
        } catch (e) {
          const leftover = (await steps.undo?.()) ?? null;
          throw leftover === null ? e : new Invalid(failedText(e, leftover));
        }
        await steps.after?.().catch((e: unknown) => console.warn("[workplace-move] 移したあとの片付けに失敗しました", e));
      }),

    async moveToProject(chatIds, projectId, { groupId = null, by = "user", check = true, along } = {}) {
      const confirm = () => {
        refuseClosedProject(store, projectId);
        refuseLeftBehind(store, chatIds);
        for (const id of chatIds) runner.requireNoReservation(id, "ほかのプロジェクトへ移動");
      };
      // 作業中に数える（再開の待ちを消す）より前にも確かめる。書く直前にもう一度確かめるのは、会話を写す間に変わりうるため
      confirm();
      const moves = chatIds.map((chatId) => ({ chatId, input: { worktreePath: null, reason: "project_moved" as const }, into: { projectId, groupId, by } }));
      return runner.withIdleChats(chatIds, "move_workplace", "移動", () => moveChats(deps, moves, { confirm, along }), { check, forgetRecovery: true });
    },
  };
}

/** 移す先がない・移せない先（アーカイブしたプロジェクト）なら断る（呼ぶ所ごとに確かめると、呼ぶ所が増えたときに確かめ忘れが起こるため、ここ 1 か所で） */
function refuseClosedProject(store: WorkplaceMoveDeps["store"], projectId: number) {
  const target = store.projects.get(projectId);
  if (!target) throw new NotFound("移す先のプロジェクトが見つかりません");
  const refusal = moveTargetRefusal(target);
  if (refusal !== null) throw new Conflict(refusal);
}

/** 一緒に移さない子孫があれば断る（会話を写す間に子チャットができたとき。置いていくと、親だけがほかのプロジェクトにある子チャットになる） */
function refuseLeftBehind(store: WorkplaceMoveDeps["store"], chatIds: readonly number[]) {
  const moving = new Set(chatIds);
  if (chatIds.some((id) => store.chats.descendants(id).some((c) => !moving.has(c.id)))) throw new Conflict("移している間に子チャットが増えたので、移しませんでした。もう一度移してください");
}

/** 移したあと最初の実行の指示に添える、移動の知らせ（まだ知らせていない区切りがなければ null） */
export function workplaceMoveContext(pending: ChatEventDataOf<"workplace_moved"> | null): string | null {
  return pending ? `${KICKOFF_NOTICE_HEAD}\n${workplaceMoveNote(pending)}` : null;
}
