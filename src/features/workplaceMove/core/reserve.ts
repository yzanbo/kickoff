// AI が作業場所を移す予約: AI の move_workplace は予約するだけで（chat の作業の終わりの予約 reserveAtTurnEnd。種類 move_workplace・order 20・最後まで終わった作業だけ）、
// その作業が最後まで終わったら Kickoff が移し、続きの指示を送る。順番は「片付け → 移す → 予約した圧縮・消去 → 続き（＋移動の知らせ）→ 預かった『いま』→ 送信待ち」。
// 予約は作業中の様子（ChatLive の workplace_move）に出し、画面・スマホ・AI から取り消せる。同じ作業で何度も頼んだら最後のものだけを残す
import { errorMessage } from "@shared/foundation/errors";
import { newWorktreeLabel } from "@shared/chat/reservation";
import type { Chat } from "@shared/chat/types";
import type { WorktreeBase } from "@shared/foundation/worktreeBase";
import type { Project } from "@shared/projects/types";
import { KICKOFF_NOTICE_HEAD } from "@/foundation/core/aiTools/lateAnswer";
import type { WorkplaceMoveBody } from "@shared/workplaceMove/types";
import { Conflict, Invalid } from "@/foundation/core/errors";
import { newWorktreeProblem, worktreePathFor } from "@/foundation/core/workplace/worktrees";
import { descendantsOf, WorkplaceHeld, workdirOf, type ChatRunPort, type TurnEndTask, type ChatStoreDeps } from "@/features/chat/core/index";
import type { WorkplaceMover, WorkplaceMoveSteps } from "./move";
import { baseAtMove } from "./moveBase";
import type { WorkplaceMoveInput } from "./moveChats";
import { makeSteps } from "./reserved/run";
import { busyChatsIn, terminalLabel } from "./target";
import { CARRY_ONLY_NEW, otherPlace, requireCarriable, runningTerminals, workplaceMoveRefusal, type WorkplaceUserMoveDeps } from "./userMove";

/** AI が予約した移動（移す先・持っていくか・画面に出す呼び名・続きの指示） */
export interface WorkplaceMovePlan {
  body: WorkplaceMoveBody;
  /** 予約したときの、元のブランチのコミット（元を選んでいなければない） */
  baseSha?: string;
  /** 移す先の呼び名（「本体」「ワークツリー（feat/x）」「新しいワークツリー（feat/x、元: main）」） */
  label: string;
  /** 移したあとに送る続きの指示（なければ移すだけ） */
  continuation: string | null;
  /** ほかのプロジェクト（共通を含む）へ移すときの移す先（子チャットも一緒に移った先の本体へ。body は見ない） */
  projectId?: number;
}

export interface WorkplaceMoveRunDeps extends Pick<WorkplaceUserMoveDeps, "terminals" | "workplace" | "now" | "moveBases"> {
  store: WorkplaceUserMoveDeps["store"] & Pick<ChatStoreDeps, "events">;
  runner: Pick<ChatRunPort, "isBusy" | "occupiedBy" | "live" | "reservedFolders" | "reserveAtTurnEnd" | "reservationOf" | "isUnplaced" | "continuation">;
  /** 作業場所を移す関数の組（move.ts の createMover） */
  mover: WorkplaceMover;
}

/** 元のブランチの名前だけを替えた予約 */
function withBase(plan: WorkplaceMovePlan, ref: string): WorkplaceMovePlan {
  const base = { kind: "branch", ref } as const;
  return { ...plan, body: { ...plan.body, new_worktree_base: base }, label: newWorktreeLabel(plan.body.new_worktree_branch ?? "", base) };
}

/** 予約どおりに移すときの、移す先と移す前後の手順（確かめは移す関数 move の前に済ませる）。base = 新しいワークツリーの元（作る直前に読む） */
async function planAiMove(deps: WorkplaceUserMoveDeps, chat: Chat, project: Project, body: WorkplaceMoveBody, base: () => WorktreeBase | null): Promise<{ input: WorkplaceMoveInput; steps?: WorkplaceMoveSteps }> {
  const refused = await workplaceMoveRefusal(chat, project);
  if (refused) throw refused;
  const branch = body.new_worktree_branch?.trim();
  if (!branch) {
    if (body.carry) throw new Invalid(CARRY_ONLY_NEW);
    return { input: { worktreePath: (await otherPlace(deps, project, chat, body.worktree_path))?.path ?? null, reason: "ai" } };
  }
  const problem = await newWorktreeProblem(project.repo_path, branch);
  if (problem) throw new Invalid(problem);
  const fromDir = workdirOf(chat, project);
  if (body.carry) await requireCarriable(fromDir);
  const worktreePath = await worktreePathFor(project.repo_path, branch);
  return {
    input: { worktreePath, reason: "ai" },
    steps: makeSteps(deps, { chat, project, branch, folder: worktreePath, base, onlyNew: true, fromDir, carry: body.carry === true }),
  };
}

/** 利用者が選んだ移動の予約があれば断る（どちらへ移るかが決まらなくなる。ほかのプロジェクトへは子孫も一緒に移るので、子孫の予約でも） */
function refuseReserved({ store, runner }: WorkplaceMoveRunDeps, chatId: number, { projectId }: WorkplaceMovePlan): void {
  const moving = [chatId, ...(projectId === undefined ? [] : descendantsOf(store.chats, chatId).map((c) => c.id))];
  const row = moving.map((id) => runner.reservationOf(id)).find((r) => r !== null);
  if (row) throw new Conflict(`利用者が、作業場所を移す予約（${row.move.to.label}へ）をしているので、移せません。いまの作業場所のまま続け、作業を終えてください`);
}

/** 予約する（前の予約は置き換える。置き換えたなら true。済んだら・取り消したら作業中の様子からも消える） */
export function reserveMove(deps: WorkplaceMoveRunDeps, chatId: number, reserved: WorkplaceMovePlan): boolean {
  refuseReserved(deps, chatId, reserved);
  let plan = reserved;
  const shown = (): TurnEndTask["shown"] => {
    const { carry, new_worktree_branch: branch, new_worktree_base: base } = plan.body;
    return { label: plan.label, new_branch: branch ?? null, base_ref: base?.kind === "branch" ? base.ref : null, carry: Boolean(carry), continuation: plan.continuation !== null };
  };
  const task: TurnEndTask = {
    kind: "move_workplace",
    order: 20,
    label: plan.label,
    when: "completed",
    pauseQueue: false,
    shown: shown(),
    renameBase: (to) => {
      plan = withBase(plan, to);
      return { label: plan.label, shown: shown() };
    },
    run: ({ done, current, commit }) => runReservedMove(deps, chatId, () => plan, { afterFinish: done.includes("finish_worktree"), current, commit }),
    skipped: () => notMovedNotice(plan),
    cancelled: () => cancelledNote(plan),
  };
  return deps.runner.reserveAtTurnEnd(chatId, task);
}

/**
 * 利用者が予約を取り消したことを AI に伝える文（作業中ならその場で足し、足せなければ次の指示に一度だけ添える。
 * 取り消したことを知らないまま「移ってから続けます」と答えたり、移ったつもりで進めたりしないように）
 */
function cancelledNote(plan: WorkplaceMovePlan): string {
  return `${KICKOFF_NOTICE_HEAD} 利用者が、あなたが予約した作業場所の移動（${plan.label}へ）を取り消しました。作業が終わっても移らず、続きの指示も送りません。いまの作業場所のまま続けてください。`;
}

/** 止めた・失敗した作業では移さない（予約を消し、そう知らせる） */
function notMovedNotice(plan: WorkplaceMovePlan): string {
  return `作業が最後まで終わらなかったので、AI が予約した「${plan.label}へ移る」はしませんでした（予約を取り消しました）`;
}

/**
 * 最後まで終わった作業の終わり（段階 settling）に、予約どおり移す。latest = いまの予約（元のブランチの名前が変わると替わる）。片付けの予約が同じチャットにあれば、先にそれを済ませてある（afterFinish）。
 * 移せたら続きの指示を置く（placeContinuation）。移せなければお知らせを残し、続きは送らない。
 * 用意の間に取り消された・終了に入ったなら、用意を元に戻して移さない（会話を写し始めたら取り消しは断る。commit）。移すチャット（子チャットごと移すときは子も）・移す先の作業場所が片付け中なら、1 つも移さずに wait（片付けが終わったらもう一度）。
 * このあと殻がいつもの作業の終わりの処理（圧縮・預かった「いま」・送信待ち）を続ける
 */
async function runReservedMove(deps: WorkplaceMoveRunDeps, chatId: number, latest: () => WorkplaceMovePlan, { afterFinish, current, commit }: { afterFinish: boolean; current(): boolean; commit(): boolean }): Promise<"done" | "wait"> {
  const { store, runner } = deps;
  const plan = latest();
  let committed = false;
  /** ここから先は戻せない（取り消された・終了に入ったなら投げる。理由は、下の catch が committed と current で見分ける） */
  const confirm = () => {
    committed = commit();
    if (!committed) throw new Error("予約が取り消されたため");
  };
  // 移すチャット自身は作業の終わりにすること（settling）の中で移すので、そのチャットは次の作業が始まったときだけ作業中に数える
  const isBusy = (id: number) => (id === chatId ? runner.live(id).phase !== "settling" && runner.isBusy(id) : runner.isBusy(id));
  try {
    if (isBusy(chatId)) throw new Error("待つ間に次の作業が始まったため");
    const chat = store.chats.get(chatId);
    const project = chat ? store.projects.get(chat.project_id) : undefined;
    if (!chat || !project) return "done";
    const family = plan.projectId === undefined ? [] : descendantsOf(store.chats, chatId);
    if ([chat, ...family].some((c) => runner.occupiedBy(c.id) === "held")) return "wait";
    if (plan.projectId !== undefined) {
      // ほかのプロジェクトへ: 画面の「プロジェクトを変更」（POST /api/chats/:chatId/move）と同じく子チャットも移す（どれかが作業中なら移さない）
      if (family.some((c) => isBusy(c.id))) throw new Error("子チャットが作業中のため");
      confirm();
      await deps.mover.moveToProject([chat, ...family].map((c) => c.id), plan.projectId, { by: "ai", check: false });
      if (plan.continuation !== null) runner.continuation(chatId, plan.continuation, false);
      return "done";
    }
    // 移す先が本体で、片付けで本体に戻ったなら、移す予約は済んだものとする
    const { base, gone } = await baseAtMove(project.repo_path, plan.body.new_worktree_base ?? null, plan.baseSha);
    const body: WorkplaceMoveBody = afterFinish ? { ...plan.body, carry: false } : plan.body;
    const done = !body.new_worktree_branch && body.worktree_path === chat.worktree_path;
    if (!done) {
      const dir = workdirOf(chat, project);
      const target = body.new_worktree_branch ? undefined : body.worktree_path;
      const busy = busyChatsIn(store, runner, project.id, chatId, target);
      const running = runningTerminals(deps, dir, project.id).map(terminalLabel);
      const { input, steps } = await planAiMove(
        { store, reservedFolders: () => runner.reservedFolders(), terminals: deps.terminals, workplace: deps.workplace, now: deps.now, moveBases: deps.moveBases },
        chat,
        project,
        body,
        // 用意の間に、元のブランチの名前が変わることがある
        () => (gone === null ? (latest().body.new_worktree_base ?? null) : base),
      );
      if (!current()) return "done";
      await deps.mover.move(chatId, { ...input, ...(running.length ? { running } : {}), ...(busy ? { busy } : {}), ...(afterFinish ? { afterFinish: true } : {}), ...(gone === null ? {} : { baseGone: gone }) }, { ...steps, confirm });
    } else confirm();
    // 移したあとの続きの指示を出す箱に置く（止めていて送らないときはお知らせを残す。@shared/chat/outbox の placeContinuation）
    if (plan.continuation !== null) runner.continuation(chatId, plan.continuation, afterFinish);
  } catch (e) {
    if (e instanceof WorkplaceHeld) return "wait";
    if (!committed && !current()) return "done";
    store.events.add(chatId, { type: "notice", message: `AI が予約した「${latest().label}へ移る」ができませんでした（${errorMessage(e)}）。元の作業場所のまま、続きの指示は送りません` });
  }
  return "done";
}
