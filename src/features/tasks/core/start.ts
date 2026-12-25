// 1 件の画面の頼むボタン（状態ごとの並びと移す先は @shared/tasks/startButtons）で頼む: 頼み方（表 task_prompts。変えていない種類は既定の文）と、
// 新しいチャットで始める・いまあるチャットで直す・いまあるチャットに実装後レビューを頼む・いまあるチャットにほかのボタンで頼む・新しいワークツリーのブランチの名前の案を AI に聞く。
// どの道も、ロック中の［続ける］を断り（startMoves の checkAsk・startMove）、頼んだチャットを作業を頼まれたチャットにし、新しい依頼の番号を出して
// いまの番号にする。送る依頼には依頼の印（requestGate.ts。番号と頼んだときの状態）を付け、送る直前に古くなっていれば送信待ちから外す
import type { DatabaseSync } from "node:sqlite";
import type { BusEvent } from "@shared/foundation/contract";
import type { SendResult } from "@shared/chat/send";
import type { Chat, QueueGateMeta } from "@shared/chat/types";
import { isCommonProject } from "@shared/projects/kinds";
import type { Project } from "@shared/projects/types";
import type { ProviderId } from "@shared/settings/types";
import type { TaskBranchSettings } from "@shared/tasks/branches";
import { taskPromptsOf, type TaskPrompt, type TaskPromptKind } from "@shared/tasks/prompts";
import { reviewingSideOf } from "@shared/tasks/reviews";
import { isFixButton, recordsImplWorkplace, startButtonOf } from "@shared/tasks/startButtons";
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
import { implWorkplaceUnavailableMessage, matchesImplWorkplace, workplaceOfChat, type ImplWorkplaceResolution, type TaskWorkplace } from "@shared/tasks/workplace";
import { Conflict, Invalid, NotFound } from "@/foundation/core/errors";
import type { Log } from "@/foundation/core/kernel";
import { requireWorktree } from "@/foundation/core/workplace/worktrees";
import type { AgentProvider } from "@/features/ai/core/index";
import type { StartNewChat } from "@/features/chat/core/index";
import { suggestTaskBranch } from "./branchSuggest";
import type { TaskChats } from "./chats";
import { createTaskPromptStore } from "./db/prompts";
import type { TaskRow } from "./db/tasks";
import type { TaskEdits } from "./edits";
import { taskRequestMeta } from "./requestGate";
import type { TaskService } from "./service";
import { cannotAskWith } from "./startMoves";

export interface TaskStartDeps {
  db: DatabaseSync;
  log: Log;
  publish(event: BusEvent): void;
  service: Pick<TaskService, "require" | "detail" | "folderPathOf">;
  branchSettings: Pick<TaskService["branchSettings"], "get" | "set">;
  chats: Pick<TaskChats, "link">;
  edits: Pick<TaskEdits, "setState" | "reviews" | "recordImplWorkplace" | "checkAsk" | "startMove" | "finishStartMove" | "rollbackStartMove" | "reserveRequest" | "setWorker">;
  /** 新しいチャットを作って最初の依頼を送る（chat の startNewChat。共通のワークツリーの断り・ワークツリーを作るのもここ） */
  startChat: StartNewChat;
  /** チャットを引く */
  chatOf(chatId: number): Chat | undefined;
  /** 既存チャットへ依頼を送る（作業中なら送信待ちへ。依頼の印を付ける。実装後レビューは送信待ちの後ろに並べる queueBehindExisting も渡す） */
  sendChat(chatId: number, text: string, opts: { options?: TaskChatOptionsPatch; gate: QueueGateMeta; queueBehindExisting?: boolean }): Promise<SendResult>;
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
  /**
   * 実装後レビューを新しいチャットで頼む前に、頼んだ作業場所が実装した作業場所かを確かめる（409）。
   * 送る直前の照らし合わせは信頼の確かめで待つ道でしか通らないので、信頼の有無にかかわらずチャットを作る前にここで断る。
   * このプロジェクトのワークツリーでない指定は、chat の newChat と同じ requireWorktree で先に断る（400 のまま）。本体のパスは本体として比べる（existingWorktree と同じ）
   */
  const requireReviewWorkplace = async (project: Project, task: TaskRow, body: NewTaskChatBody): Promise<void> => {
    if (body.new_worktree_branch !== undefined) throw new Conflict("レビューは実装した作業場所で始めます（新しいワークツリーでは始められません）");
    const found = await requireWorktree(project.repo_path, body.worktree_path);
    const impl = await d.implWorkplace(project, task);
    if (impl.kind === "unavailable") throw new Conflict(implWorkplaceUnavailableMessage(impl.reason));
    if (!matchesImplWorkplace({ worktree_path: found && !found.main ? found.path : null }, impl)) {
      throw new Conflict("実装した作業場所と異なるため、レビューを始められません");
    }
  };
  /** 頼む先のいまあるチャット（ない・ほかのプロジェクト・アーカイブ済みは断る。cannot = 断る文の終わり「修正を始められません」など） */
  const requireTarget = (project: Project, chatId: number, cannot: string): Chat => {
    const target = d.chatOf(chatId);
    if (!target) throw new NotFound("チャットが見つかりません");
    if (target.project_id !== project.id) throw new Invalid(`別のプロジェクトのチャットでは${cannot}`);
    if (target.archived_at !== null) throw new Conflict(`アーカイブ済みのチャットでは${cannot}`);
    return target;
  };
  /**
   * 新しいチャット（chatId）をつないだあと（最初の作業の前）に、押したボタンで移し、実装の作業場所を記録し、作業を頼まれたチャットにして request（その依頼の番号）を
   * いまの番号にし、レビューの回を始める。状態は読み直す（チャットを作っている間に変わって、そのボタンがもうなければ何もしない。送信待ちに入れた依頼は、
   * いまの番号にならないので送る直前に外れる）。直すボタンはチャットを始める前に移してあるので、作業場所と作業を頼まれたチャットだけを決める
   * （作るまで分からないため。知らせは始めたあとにまとめて出す）。
   * 回は送信待ちに入らずに AI が始めるときだけここで始める（送信待ちに入ったら、送るときに依頼の印の onStart で始める）
   */
  const afterLink = async (project: Project, number: number, kind: TaskPromptKind, moved: boolean, workplace: TaskWorkplace | null, queued: boolean, chatId: number, request: number): Promise<void> => {
    const implWorkplace = recordsImplWorkplace(kind) ? workplace : null;
    if (moved) {
      if (implWorkplace) await d.edits.recordImplWorkplace(project, number, implWorkplace, { silent: true });
      await d.edits.setWorker(project, number, chatId, request, { silent: true });
      return;
    }
    const current = d.service.require(project, number);
    const button = startButtonOf(current.state, kind);
    if (button === null) return;
    if (button.moveTo !== null) await d.edits.setState(project, number, button.moveTo, "user", { via: "start", chatId, request, ...(implWorkplace ? { implWorkplace } : {}) });
    else {
      if (implWorkplace) await d.edits.recordImplWorkplace(project, number, implWorkplace, { silent: true });
      await d.edits.setWorker(project, number, chatId, request);
    }
    const side = reviewingSideOf(button.moveTo ?? current.state);
    if (side !== null && !queued) await d.edits.reviews.begin(project, number, side, side === "impl" ? workplace : null);
  };
  /**
   * 頼むボタンで移して（startMove）から、いまあるチャットへ依頼の印を付けて送る。送れたら控えと知らせを出し、送れなければ戻す（実行する・直す・［続ける］は作業場所も記録する）。
   * review = 実装後レビュー（照らし合わせてから頼み、送信待ちがあれば後ろに並べる）
   */
  const sendAfterMove = async (project: Project, number: number, body: FixTaskChatBody, target: Chat, review = false): Promise<FixTaskChatResult> => {
    const implWorkplace = recordsImplWorkplace(body.kind) ? workplaceOfChat(target) : undefined;
    const started = d.edits.startMove(project, number, body.kind, "user", { chatId: target.id, implWorkplace });
    try {
      const gate = taskRequestMeta({ project_id: project.id, task_id: started.row.id, task_number: number, request_number: started.request, state: started.row.state, records_workplace: recordsImplWorkplace(body.kind) });
      const sent = await d.sendChat(target.id, body.text, { ...(body.options ? { options: body.options } : {}), gate, ...(review ? { queueBehindExisting: true } : {}) });
      await d.edits.finishStartMove(project, started.row, started.cancel);
      return { result: sent.result, chat: sent.chat, detail: await d.service.detail(project, number) };
    } catch (err) {
      await d.edits.rollbackStartMove(project, number, started.undo).catch(() => undefined);
      throw err;
    }
  };
  return {
    prompts,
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
     * 新しいチャットで頼む（kind = 押したボタンの頼み方。いまの状態にそのボタンがなければ断る）。つなぐのは作ったあと・最初の作業の前（beforeRun）にし、
     * 最初の作業の文脈からタスクの中身が入るようにする。ボタンの移す先へは、送信待ちに入れたときも移す。直すボタンは先に移してから（直す範囲の ☑ が 0 件なら断る）
     * チャットを始め、始められなければ戻す。ほかのボタンは、作ったあと（afterLink）に移す
     */
    async newChat(project: Project, number: number, body: NewTaskChatBody): Promise<NewTaskChatResult> {
      const task = d.service.require(project, number);
      if (startButtonOf(task.state, body.kind) === null) throw new Conflict(cannotAskWith(task.state, body.kind));
      // ロック中の［続ける］は、チャットを作る前に断る
      d.edits.checkAsk(project, number);
      if (body.kind === "review") await requireReviewWorkplace(project, task, body);
      // 直すボタンは移すときに、ほかのボタンは作る前に依頼の番号を出す（いまの番号にするのは、つないだあと）。印の状態は、ボタンで移したあとの状態
      const fixStart = isFixButton(task.state, body.kind) ? d.edits.startMove(project, number, body.kind, "user", { chatId: null }) : null;
      const request = fixStart?.request ?? d.edits.reserveRequest(project, number);
      const state = fixStart?.row.state ?? startButtonOf(task.state, body.kind)?.moveTo ?? task.state;
      const gate = taskRequestMeta({ project_id: project.id, task_id: task.id, task_number: number, request_number: request, state, records_workplace: recordsImplWorkplace(body.kind) });
      const moving: Promise<unknown>[] = [];
      let chat;
      try {
        chat = await d.startChat(project, {
          prompt: body.text,
          ...(body.new_worktree_branch !== undefined ? { newWorktree: { branch: body.new_worktree_branch, base: body.new_worktree_base ?? null } } : {}),
          worktreePath: body.worktree_path,
          ...(body.provider !== undefined ? { provider: body.provider } : {}),
          ...(body.options !== undefined ? { options: body.options } : {}),
          gate,
          beforeRun: (made, meta) => {
            d.chats.link(project, number, made.id, "user", false);
            // 用意を待つ新しいワークツリーは、まだ決まっていない（移ったあと、送るときに依頼の印の onStart が記録する）
            const unplaced = body.new_worktree_branch !== undefined && made.worktree_path === null;
            moving.push(afterLink(project, number, body.kind, fixStart !== null, unplaced ? null : workplaceOfChat(made), meta.queued, made.id, request));
          },
        });
      } catch (err) {
        if (fixStart) await d.edits.rollbackStartMove(project, number, fixStart.undo).catch(() => undefined);
        throw err;
      }
      // 移せなくてもチャットはもう動いているので、断らずに残す（1 件の画面は移す前の状態のまま）
      await Promise.all(moving.map((p) => p.catch((err: unknown) => d.log.warn("頼んだタスクの状態を移せませんでした", err))));
      if (fixStart) await d.edits.finishStartMove(project, d.service.require(project, number), fixStart.cancel);
      return { chat, detail: await d.service.detail(project, number) };
    },
    /**
     * 確認の状態から、いまあるチャットで直すボタンの修正を始める（kind = 押した直すボタンの頼み方。いまの状態の直すボタンでなければ断る）。
     * 先に状態を移して（直す範囲の ☑ が 0 件なら断る）から送り、送れたら控え・SSE を反映する。送れなければ移す前の状態と記録を戻す
     */
    async fixInChat(project: Project, number: number, body: FixTaskChatBody): Promise<FixTaskChatResult> {
      const task = d.service.require(project, number);
      if (!isFixButton(task.state, body.kind)) throw new Conflict(cannotAskWith(task.state, body.kind));
      return sendAfterMove(project, number, body, requireTarget(project, body.chat_id, "修正を始められません"));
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
      return sendAfterMove(project, number, body, requireTarget(project, body.chat_id, "頼めません"));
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
      const check = await d.verifyReview(project, number, target);
      if (!check.ok) throw new Conflict(check.reason);
      return sendAfterMove(project, number, { ...body, kind: "review" }, target, true);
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
