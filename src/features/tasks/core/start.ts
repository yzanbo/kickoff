// 1 件の画面の頼むボタン（状態ごとの並びと移す先は @shared/tasks/startButtons）で頼む: 頼み方（表 task_prompts。変えていない種類は既定の文）と、
// 新しいチャットで始める・いまあるチャットで直す・いまあるチャットに実装後レビューを頼む・いまあるチャットにほかのボタンで頼む・新しいワークツリーのブランチの名前の案を AI に聞く。
// 新しいチャットで始めるのは startNewChat.ts。
// どの道も、ロック中の［続ける］を断り（startMoves の checkAsk・startMove）、頼んだチャットを作業を頼まれたチャットにし、新しい依頼の番号を出して
// いまの番号にする。送る依頼には依頼の印（requestGate.ts。番号と頼んだときの状態）を付け、送る直前に古くなっていれば送信待ちから外す
import type { DatabaseSync } from "node:sqlite";
import type { BusEvent } from "@shared/foundation/contract";
import type { ReserveMoveBody } from "@shared/chat/reservation";
import type { SendResult } from "@shared/chat/send";
import type { Chat, QueueGateMeta } from "@shared/chat/types";
import { isCommonProject } from "@shared/projects/kinds";
import type { Project } from "@shared/projects/types";
import type { ProviderId } from "@shared/settings/types";
import type { TaskBranchSettings } from "@shared/tasks/branches";
import { taskPromptsOf, type TaskPrompt, type TaskPromptKind } from "@shared/tasks/prompts";
import { isFixButton, recordsImplWorkplace, startButtonOf } from "@shared/tasks/startButtons";
import type { TaskChatMove } from "@shared/tasks/startDraft";
import type {
  FixTaskChatBody,
  FixTaskChatResult,
  NewTaskChatBody,
  NewTaskChatResult,
  ReviewTaskChatBody,
  ReviewTaskChatResult,
  StartTaskChatBody,
  StartTaskChatResult,
  TaskBranchNameBody,
  TaskBranchNameResult,
  TaskChatOptionsPatch,
} from "@shared/tasks/types";
import { workplaceOfChat, type ImplWorkplaceResolution } from "@shared/tasks/workplace";
import { Conflict, Invalid, NotFound } from "@/foundation/core/errors";
import type { Log } from "@/foundation/core/kernel";
import type { AgentProvider } from "@/features/ai/core/index";
import type { ReservedMessage, StartNewChat } from "@/features/chat/core/index";
import { suggestTaskBranch } from "./branchSuggest";
import type { TaskChats } from "./chats";
import { createTaskPromptStore } from "./db/prompts";
import type { TaskRow } from "./db/tasks";
import type { TaskEdits } from "./edits";
import { requestMetaOf } from "./requestMark";
import type { TaskService } from "./service";
import { cannotAskWith, type StartedMove } from "./startMoves";
import { createTaskNewChat } from "./startNewChat";

export interface TaskStartDeps {
  db: DatabaseSync;
  log: Log;
  publish(event: BusEvent): void;
  service: Pick<TaskService, "require" | "detail" | "folderPathOf" | "startDrafts">;
  branchSettings: Pick<TaskService["branchSettings"], "get" | "set">;
  chats: Pick<TaskChats, "link">;
  edits: Pick<TaskEdits, "setState" | "reviews" | "recordImplWorkplace" | "checkAsk" | "startMove" | "finishStartMove" | "undoStartMove" | "rollbackStartMove" | "reserveRequest" | "setWorker">;
  /** 新しいチャットを作って最初の依頼を送る（chat の startNewChat。共通のワークツリーの断り・ワークツリーを作るのもここ） */
  startChat: StartNewChat;
  /** チャットを引く */
  chatOf(chatId: number): Chat | undefined;
  /** 既存チャットへ依頼を送る（作業中なら送信待ちへ。依頼の印を付ける。実装後レビューと、作業場所の予約があるチャットへの依頼は、手が空いていても送信待ちの後ろに並べる queueBehindExisting も渡す） */
  sendChat(chatId: number, text: string, opts: { options?: TaskChatOptionsPatch; gate: QueueGateMeta; queueBehindExisting?: boolean }): Promise<SendResult>;
  /** 作業場所を移してから送る予約に置く（message は移す先の確かめのあとに呼ばれる。chat の reserveMove） */
  reserveMove(chatId: number, move: ReserveMoveBody, message: () => ReservedMessage): Promise<unknown>;
  /** そのチャットの、まだ移っていない予約の移す先（reservedRequests.ts の moveOf） */
  moveOf(chatId: number): TaskChatMove | null;
  /** そのチャットに、そのタスクのいまの依頼の予約があるか（reservedRequests.ts の heldFor） */
  heldFor(chatId: number, taskId: number): boolean;
  /** 頼み直している間、そのタスクの前の予約を外さない（reservedRequests.ts の whileAsking） */
  whileAsking<T>(taskId: number, ask: () => Promise<T>): Promise<T>;
  /** 実装した作業場所（いまのワークツリーの一覧で確かめ直す。workplace.resolve の fresh） */
  implWorkplace(project: Project, task: TaskRow): Promise<ImplWorkplaceResolution>;
  /** いまあるチャットへ実装後レビューを頼む前の照らし合わせ（reviewCheck.verify の ask） */
  verifyReview(project: Project, number: number, chat: Chat): Promise<{ ok: true } | { ok: false; reason: string }>;
  /** AI ごとのプロバイダー（ブランチの名前の案を 1 回だけ聞く） */
  providers: Record<ProviderId, AgentProvider>;
  /** タスクの置き場を AI に見せてよいか（AI に見せないノートの中なら、.md を案の元にしない） */
  visible(project: Project): boolean;
}

export type TaskStart = ReturnType<typeof createTaskStart>;

export function createTaskStart(d: TaskStartDeps) {
  const store = createTaskPromptStore(d.db);
  const prompts = (project: Project): TaskPrompt[] => taskPromptsOf(store.saved(project.id));
  /** 頼む先のいまあるチャット（ない・ほかのプロジェクト・アーカイブ済みは断る。cannot = 断る文の終わり「修正を始められません」など） */
  const requireTarget = (project: Project, chatId: number, cannot: string): Chat => {
    const target = d.chatOf(chatId);
    if (!target) throw new NotFound("チャットが見つかりません");
    if (target.project_id !== project.id) throw new Invalid(`別のプロジェクトのチャットでは${cannot}`);
    if (target.archived_at !== null) throw new Conflict(`アーカイブ済みのチャットでは${cannot}`);
    return target;
  };
  /**
   * 頼むボタンで移して（startMove）から、いまあるチャットへ依頼の印を付けて送る。送れたら控えと知らせを出し、送れなければ戻す（実行する・直す・［続ける］は作業場所も記録する）。
   * review = 実装後レビュー（照らし合わせてから頼み、送信待ちがあれば後ろに並べる）
   */
  const sendAfterMove = async (project: Project, number: number, body: FixTaskChatBody, target: Chat, review = false): Promise<ReviewTaskChatResult> => {
    // 同じタスクのいまの依頼が予約で待っているチャットへ頼み直すと、予約は古くなって外れ、選んだ作業場所へ移らずに始まってしまう
    if (d.heldFor(target.id, d.service.require(project, number).id)) {
      d.edits.checkAsk(project, number);
      throw new Conflict("このチャットには、このタスクを始める予約があります。チャットで予約を始めるか、やめてから頼んでください");
    }
    // 前に作業場所の予約があれば、手が空いていても（予約が人の答えを待っていても）その後ろに並び、移った先で動く。作業場所は送るときに記録する（依頼の印の onStart）
    const behindMove = d.moveOf(target.id) !== null;
    const implWorkplace = recordsImplWorkplace(body.kind) && !behindMove ? workplaceOfChat(target) : undefined;
    const started = d.edits.startMove(project, number, body.kind, "user", { chatId: target.id, implWorkplace });
    try {
      const gate = requestMetaOf(project, body.kind, started, undefined);
      const sent = await d.sendChat(target.id, body.text, { ...(body.options ? { options: body.options } : {}), gate, ...(review || behindMove ? { queueBehindExisting: true } : {}) });
      d.service.startDrafts.clear(started.row.id, body.kind);
      await d.edits.finishStartMove(project, started.row, started.cancel);
      return { result: sent.result, chat: sent.chat, detail: await d.service.detail(project, number) };
    } catch (err) {
      await d.edits.rollbackStartMove(project, number, started.undo).catch(() => undefined);
      throw err;
    }
  };
  /**
   * 作業場所を移してから頼む: 用意を待たずに予約し（移す先の確かめが済んでから、頼むボタンで移す）、行には、送るときに行う分と取りやめたら戻すものを持たせる
   * （requestMark.ts の ReservedRequest）。予約できなければ戻す
   */
  const reserveAfterMove = async (project: Project, number: number, body: FixTaskChatBody, move: ReserveMoveBody, target: Chat): Promise<FixTaskChatResult> => {
    const made: { move: StartedMove | null } = { move: null };
    try {
      await d.reserveMove(target.id, move, () => {
        const started = d.edits.startMove(project, number, body.kind, "user", { chatId: target.id, reserved: true });
        made.move = started;
        const gate = requestMetaOf(project, body.kind, started, body.draft ?? null);
        return { text: body.text, ...(body.options ? { options: body.options } : {}), gate };
      });
    } catch (err) {
      if (made.move) await d.edits.rollbackStartMove(project, number, made.move.undo).catch(() => undefined);
      throw err;
    }
    const row = d.service.require(project, number);
    d.service.startDrafts.clear(row.id, body.kind);
    await d.edits.finishStartMove(project, row, null);
    return { result: "reserved", chat: d.chatOf(target.id) ?? target, detail: await d.service.detail(project, number) };
  };
  /** 頼み直している途中として動かす（送れなければ、前の担当の予約へ戻るため） */
  const asking = async <T>(project: Project, number: number, ask: () => Promise<T>): Promise<T> => d.whileAsking(d.service.require(project, number).id, ask);
  const askInChat = (project: Project, number: number, body: FixTaskChatBody, target: Chat): Promise<FixTaskChatResult> => {
    const { move } = body;
    return asking(project, number, () => (move ? reserveAfterMove(project, number, body, move, target) : sendAfterMove(project, number, body, target)));
  };
  const newChat = createTaskNewChat(d);
  return {
    prompts,
    newChat: (project: Project, number: number, body: NewTaskChatBody): Promise<NewTaskChatResult> => asking(project, number, () => newChat(project, number, body)),
    /** プロジェクトのタスク用ブランチ名接頭辞の固定設定 */
    branchSettings(project: Project): TaskBranchSettings {
      return d.branchSettings.get(project.id);
    },
    /** プロジェクトのタスク用ブランチ名接頭辞の固定設定を保存し SSE で知らせる（共通プロジェクトは拒否） */
    setBranchSettings(project: Project, settings: TaskBranchSettings): TaskBranchSettings {
      if (isCommonProject(project)) throw new Conflict("共通プロジェクトではブランチ名の接頭辞設定は使えません");
      const saved = d.branchSettings.set(project.id, settings);
      d.publish({ type: "task_branch_settings", project_id: project.id, settings: saved });
      return saved;
    },
    /** 頼み方を変える（前後の空白を除き、空なら既定に戻す）。開いているどのウィンドウの欄・ボタンも入れ替えるよう知らせる */
    setPrompt(project: Project, kind: TaskPromptKind, text: string | null): TaskPrompt[] {
      store.set(project.id, kind, text?.trim() || null);
      const next = prompts(project);
      d.publish({ type: "task_prompts", project_id: project.id, prompts: next });
      return next;
    },
    /**
     * 確認の状態から、いまあるチャットで直すボタンの修正を始める（kind = 押した直すボタンの頼み方。いまの状態の直すボタンでなければ断る）。
     * 先に状態を移して（直す範囲の ☑ が 0 件なら断る）から送り、送れたら控え・SSE を反映する。送れなければ移す前の状態と記録を戻す
     */
    async fixInChat(project: Project, number: number, body: FixTaskChatBody): Promise<FixTaskChatResult> {
      const task = d.service.require(project, number);
      if (!isFixButton(task.state, body.kind)) throw new Conflict(cannotAskWith(task.state, body.kind));
      return askInChat(project, number, body, requireTarget(project, body.chat_id, "修正を始められません"));
    },

    /**
     * いまあるチャットに、直すボタンと実装後レビューのほかの頼むボタン（仕様レビュー開始・再レビュー・実行する・［続ける］）で頼む（kind = 押したボタンの頼み方。
     * いまの状態にそのボタンがなければ 409、直すボタンと実装後レビューは fix-chat・review-chat で頼むので 400）。ロックを確かめ、ボタンの移す先へ移し、
     * 頼んだチャットを作業を頼まれたチャットにしてから送る（作業中なら送信待ちへ）。送れなければ、移す前の状態と作業を頼まれたチャットへ戻す。
     * 仕様レビューの回は、送るときに依頼の印の onStart で始まる
     */
    async startInChat(project: Project, number: number, body: StartTaskChatBody): Promise<StartTaskChatResult> {
      const task = d.service.require(project, number);
      if (body.kind === "review" || isFixButton(task.state, body.kind)) throw new Invalid("直すボタンは fix-chat、実装後レビューは review-chat で頼みます");
      if (startButtonOf(task.state, body.kind) === null) throw new Conflict(cannotAskWith(task.state, body.kind));
      return askInChat(project, number, body, requireTarget(project, body.chat_id, "頼めません"));
    },

    /**
     * いまあるチャットへ実装後レビューを頼む（照らし合わせてから、ボタンの移す先（実装後レビュー中）へ移し、頼んだチャットを作業を頼まれたチャットにして、
     * 依頼の印を付けて送る。空きなら今すぐ、作業中なら送信待ちの最後へ。送れなければ移す前の状態へ戻す）。回は、送るときに依頼の印の onStart で始まる。
     * 照らし合わせのあいだに状態が変わっていることがあるので、startMove が読み直す（実装後レビュー中の［続ける］は移さずに、作業を頼まれたチャットだけ決める）
     */
    async reviewInChat(project: Project, number: number, body: ReviewTaskChatBody): Promise<ReviewTaskChatResult> {
      d.service.require(project, number);
      const target = d.chatOf(body.chat_id);
      if (!target) throw new NotFound("チャットが見つかりません");
      // 前に作業場所の予約があれば、その後ろに並んで移った先で動く
      const move = d.moveOf(target.id);
      const check = await d.verifyReview(project, number, move ? { ...target, worktree_path: move.worktree_path } : target);
      if (!check.ok) throw new Conflict(check.reason);
      return asking(project, number, () => sendAfterMove(project, number, { ...body, kind: "review" }, target, true));
    },
    /**
     * 新しいワークツリーのブランチの名前の案。AI に 1 回だけ問い合わせて接頭辞設定の反映・Git 形式検証・重複回避を行う
     */
    branchName(project: Project, number: number, body: TaskBranchNameBody): Promise<TaskBranchNameResult> {
      return suggestTaskBranch(
        {
          require: d.service.require,
          folderPathOf: d.service.folderPathOf,
          providers: d.providers,
          branchSettings: d.branchSettings,
          visible: d.visible,
        },
        project,
        number,
        body,
      );
    },
  };
}
