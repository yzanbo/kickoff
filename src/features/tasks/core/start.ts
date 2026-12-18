// 1 件の画面のボタン（調べる・実行する・続ける・レビューを頼む）で頼む: 頼み方（表 task_prompts。変えていない種類は既定の文）と、新しいチャットで始める・
// 新しいワークツリーのブランチの名前の案を AI に聞く。いまあるチャットに頼むときは、画面が状態を変えてからチャットの送る API で送る（ここは通らない）
import type { DatabaseSync } from "node:sqlite";
import type { BusEvent } from "@shared/foundation/contract";
import { TASK_STATE_LABELS } from "@shared/chat/chatTask";
import type { SendResult } from "@shared/chat/send";
import type { Chat, QueueGateMeta } from "@shared/chat/types";
import { isCommonProject } from "@shared/projects/kinds";
import type { Project } from "@shared/projects/types";
import type { ProviderId } from "@shared/settings/types";
import type { TaskBranchSettings } from "@shared/tasks/branches";
import { canAskReview, startMoveOf } from "@shared/tasks/flow";
import { promptKindOf, taskPromptsOf, type TaskPrompt, type TaskPromptKind } from "@shared/tasks/prompts";
import type { FixTaskChatBody, FixTaskChatResult, NewTaskChatBody, NewTaskChatResult, ReviewTaskChatBody, ReviewTaskChatResult, TaskBranchNameBody, TaskBranchNameResult, TaskChatOptionsPatch } from "@shared/tasks/types";
import { implWorkplaceUnavailableMessage, matchesImplWorkplace, workplaceOfChat, type ImplWorkplaceResolution } from "@shared/tasks/workplace";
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
import { taskReviewGateMeta } from "./reviewGate";
import type { TaskService } from "./service";

export interface TaskStartDeps {
  db: DatabaseSync;
  log: Log;
  publish(event: BusEvent): void;
  service: Pick<TaskService, "require" | "detail" | "folderPathOf">;
  branchSettings: Pick<TaskService["branchSettings"], "get" | "set">;
  chats: Pick<TaskChats, "link">;
  edits: Pick<TaskEdits, "setState" | "recordReviewWorkplace" | "recordImplWorkplace" | "startFix" | "finishFixStart" | "rollbackFixStart">;
  /** 新しいチャットを作って最初の依頼を送る（chat の startNewChat。共通のワークツリーの断り・ワークツリーを作るのもここ） */
  startChat: StartNewChat;
  /** チャットを引く */
  chatOf(chatId: number): Chat | undefined;
  /** 既存チャットへ依頼を送る（作業中なら送信待ちへ。レビュー依頼はゲート情報と待ち行列維持フラグを渡す） */
  sendChat(chatId: number, text: string, opts?: { options?: TaskChatOptionsPatch; gate?: QueueGateMeta; queueBehindExisting?: boolean }): Promise<SendResult>;
  /** 実装した作業場所（いまのワークツリーの一覧で確かめ直す。workplace.resolve の fresh） */
  implWorkplace(project: Project, task: TaskRow): Promise<ImplWorkplaceResolution>;
  /** 既存チャットへのレビュー投入前照合（reviewGate.verify） */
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
   * 実装後レビュー待ち・実装後レビュー中・実装後レビュー修正済みのタスクを新しいチャットで頼む前に、頼んだ作業場所が実装した作業場所かを確かめる（409）。
   * 照合の印（gate）は信頼の確かめで待つ道でしか行に付かないので、信頼の有無にかかわらずチャットを作る前にここで断る。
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
     * 新しいチャットで頼む。つなぐのは作ったあと・最初の作業の前（beforeRun）にし、最初の作業の文脈からタスクの中身が入るようにする。
     * 実装後レビュー確認からのレビュー指摘修正（fix_finding_ids）は、先にコアで対象と状態を保存してから起動する（失敗時は依頼を始めない）。
     * 実装待ち・実装後レビュー待ち・実装後レビュー修正済みなら同じところで実装中・実装後レビュー中へ移し、レビュー時は実際の作業場所を記録する
     */
    async newChat(project: Project, number: number, body: NewTaskChatBody): Promise<NewTaskChatResult> {
      const task = d.service.require(project, number);
      const startingFix = task.state === "impl_review_checking" && body.fix_finding_ids !== undefined;
      if (!startingFix && promptKindOf(task.state) === null) throw new Conflict(`${TASK_STATE_LABELS[task.state]}のタスクには頼めません`);
      const reviewMeta = canAskReview(task.state) ? taskReviewGateMeta(project.id, number) : undefined;
      if (reviewMeta) await requireReviewWorkplace(project, task, body);
      const fixStart = startingFix ? d.edits.startFix(project, number, body.fix_finding_ids ?? [], "user") : null;
      const moving: Promise<unknown>[] = [];
      let chat;
      try {
        chat = await d.startChat(project, {
          prompt: body.text,
          newWorktreeBranch: body.new_worktree_branch,
          worktreePath: body.worktree_path,
          ...(body.provider !== undefined ? { provider: body.provider } : {}),
          ...(body.options !== undefined ? { options: body.options } : {}),
          ...(reviewMeta ? { gate: reviewMeta } : {}),
          beforeRun: (made, meta) => {
            d.chats.link(project, number, made.id, "user", false);
            // 信頼確認等で送信待ちに入ったレビュー依頼は、実際に startTurn が動き出す onStart まで状態遷移を待つ
            if (meta.queued && reviewMeta) return;
            // ワークツリーを作っている間に状態が変わっていることがあるので、読み直してから
            const current = d.service.require(project, number);
            const workplace = workplaceOfChat(made);
            const moveTo = startMoveOf(current.state);
            if (moveTo !== null) {
              moving.push(
                d.edits.setState(
                  project,
                  number,
                  moveTo,
                  "user",
                  moveTo === "impl_reviewing" ? { workplace } : moveTo === "implementing" ? { implWorkplace: workplace } : {},
                ),
              );
            } else if (current.state === "implementing" || current.state === "impl_review_fixing") {
              moving.push(d.edits.recordImplWorkplace(project, number, workplace, { silent: fixStart !== null }));
            } else if (current.state === "impl_reviewing") {
              moving.push(d.edits.recordReviewWorkplace(project, number, workplace));
            }
          },
        });
      } catch (err) {
        if (fixStart) await d.edits.rollbackFixStart(project, number, fixStart.prevChangedAt, fixStart.eventIds, fixStart.prevImplWorkplace).catch(() => undefined);
        throw err;
      }
      // 移せなくてもチャットはもう動いているので、断らずに残す（1 件の画面は移す前の状態のまま）
      await Promise.all(moving.map((p) => p.catch((err: unknown) => d.log.warn("頼んだタスクの状態を移せませんでした", err))));
      if (fixStart) await d.edits.finishFixStart(project, d.service.require(project, number));
      return { chat, detail: await d.service.detail(project, number) };
    },
    /**
     * 実装後レビュー確認から既存チャットでレビュー指摘の修正を始める。
     * 先に対象・状態を DB へ仮確定してメッセージを送り、送信成功後に控え・SSE を反映する。送信失敗時は実装後レビュー確認と履歴を元に戻す
     */
    async fixInChat(project: Project, number: number, body: FixTaskChatBody): Promise<FixTaskChatResult> {
      const task = d.service.require(project, number);
      if (task.state !== "impl_review_checking") throw new Conflict("実装後レビュー確認のタスクだけレビュー指摘の修正を始められます");
      const target = d.chatOf(body.chat_id);
      if (!target) throw new NotFound("チャットが見つかりません");
      if (target.project_id !== project.id) throw new Invalid("別のプロジェクトのチャットでは修正を始められません");
      if (target.archived_at !== null) throw new Conflict("アーカイブ済みのチャットでは修正を始められません");
      const started = d.edits.startFix(project, number, body.fix_finding_ids, "user", workplaceOfChat(target));
      try {
        const sent = await d.sendChat(target.id, body.text, body.options ? { options: body.options } : undefined);
        await d.edits.finishFixStart(project, started.row);
        return { result: sent.result, chat: sent.chat, detail: await d.service.detail(project, number) };
      } catch (err) {
        await d.edits.rollbackFixStart(project, number, started.prevChangedAt, started.eventIds, started.prevImplWorkplace).catch(() => undefined);
        throw err;
      }
    },

    /** 既存チャットへレビュー依頼を送る（投入時照合のうえ、空きなら即時・待ち行列や作業中なら末尾へ積んで送信時に状態遷移する） */
    async reviewInChat(project: Project, number: number, body: ReviewTaskChatBody): Promise<ReviewTaskChatResult> {
      d.service.require(project, number);
      const target = d.chatOf(body.chat_id);
      if (!target) throw new NotFound("チャットが見つかりません");
      const check = await d.verifyReview(project, number, target);
      if (!check.ok) throw new Conflict(check.reason);
      const sent = await d.sendChat(target.id, body.text, {
        ...(body.options ? { options: body.options } : {}),
        gate: taskReviewGateMeta(project.id, number),
        queueBehindExisting: true,
      });
      return { result: sent.result, chat: sent.chat, detail: await d.service.detail(project, number) };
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
