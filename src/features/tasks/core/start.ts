// 1 件の画面のボタン（調べる・実行する・続ける・レビューを頼む）で頼む: 頼み方（表 task_prompts。変えていない種類は既定の文）と、新しいチャットで始める・
// 新しいワークツリーのブランチの名前の案を AI に聞く。いまあるチャットに頼むときは、画面が状態を変えてからチャットの送る API で送る（ここは通らない）
import fs from "node:fs/promises";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";
import type { BusEvent } from "@shared/foundation/contract";
import { TASK_STATE_LABELS } from "@shared/chat/chatTask";
import type { SendResult } from "@shared/chat/send";
import type { Chat, QueueGateMeta } from "@shared/chat/types";
import type { Project } from "@shared/projects/types";
import type { ProviderId } from "@shared/settings/types";
import { aiTaskBranch } from "@shared/tasks/branches";
import { reviewFileNumber, taskNameOf } from "@shared/tasks/names";
import { startMoveOf } from "@shared/tasks/flow";
import { promptKindOf, taskPromptsOf, type TaskPrompt, type TaskPromptKind } from "@shared/tasks/prompts";
import type { FixTaskChatBody, FixTaskChatResult, NewTaskChatBody, NewTaskChatResult, ReviewTaskChatBody, ReviewTaskChatResult, TaskBranchNameResult, TaskChatOptionsPatch } from "@shared/tasks/types";
import { workplaceOfChat } from "@shared/tasks/workplace";
import { asInvalid, Conflict, Invalid, NotFound } from "@/foundation/core/errors";
import type { Log } from "@/foundation/core/kernel";
import { askBranchSlug, canAsk, type AgentProvider } from "@/features/ai/core/index";
import type { StartNewChat } from "@/features/chat/core/index";
import type { TaskChats } from "./chats";
import { createTaskPromptStore } from "./db/prompts";
import type { TaskEdits } from "./edits";
import { taskReviewGateMeta } from "./reviewGate";
import type { TaskService } from "./service";

export interface TaskStartDeps {
  db: DatabaseSync;
  log: Log;
  publish(event: BusEvent): void;
  service: Pick<TaskService, "require" | "detail" | "folderPathOf">;
  chats: Pick<TaskChats, "link">;
  edits: Pick<TaskEdits, "setState" | "recordReviewWorkplace" | "recordImplWorkplace" | "startFix" | "finishFixStart" | "rollbackFixStart">;
  /** 新しいチャットを作って最初の依頼を送る（chat の startNewChat。共通のワークツリーの断り・ワークツリーを作るのもここ） */
  startChat: StartNewChat;
  /** チャットを引く */
  chatOf(chatId: number): Chat | undefined;
  /** 既存チャットへ依頼を送る（作業中なら送信待ちへ。レビュー依頼はゲート情報と待ち行列維持フラグを渡す） */
  sendChat(chatId: number, text: string, opts?: { options?: TaskChatOptionsPatch; gate?: QueueGateMeta; queueBehindExisting?: boolean }): Promise<SendResult>;
  /** 既存チャットへのレビュー投入前照合（reviewGate.verify） */
  verifyReview(project: Project, number: number, chat: Chat): Promise<{ ok: true } | { ok: false; reason: string }>;
  /** AI ごとのプロバイダー（ブランチの名前の案を 1 回だけ聞く） */
  providers: Record<ProviderId, AgentProvider>;
  /** タスクの置き場を AI に見せてよいか（AI に見せないノートの中なら、.md を案の元にしない） */
  visible(project: Project): boolean;
}

/** ブランチの名前の案の元にする .md の頭の文字数 */
const BRANCH_SOURCE_CHARS = 1500;

/**
 * タスクのフォルダの .md（フォルダと同じ名前の .md、なければ名前の順で最初の .md。レビューのファイルは除く）の頭。
 * なければ・読めなければ null（名前だけで聞く）
 */
async function taskNoteHead(folder: string, name: string): Promise<string | null> {
  const entries = await fs.readdir(folder, { withFileTypes: true }).catch(() => []);
  const notes = entries
    .filter((e) => e.isFile() && e.name.toLowerCase().endsWith(".md") && !e.name.startsWith(".") && reviewFileNumber(e.name) === null)
    .map((e) => e.name)
    .sort();
  const file = notes.find((n) => n === `${name}.md`) ?? notes[0];
  if (file === undefined) return null;
  const text = await fs.readFile(path.join(folder, file), "utf8").catch(() => null);
  return text === null ? null : text.slice(0, BRANCH_SOURCE_CHARS);
}

export type TaskStart = ReturnType<typeof createTaskStart>;

export function createTaskStart(d: TaskStartDeps) {
  const store = createTaskPromptStore(d.db);
  const prompts = (project: Project): TaskPrompt[] => taskPromptsOf(store.saved(project.id));
  return {
    prompts,
    /** 頼み方を変える（前後の空白を除き、空なら既定に戻す）。開いているどのウィンドウの欄・ボタンも入れ替えるよう知らせる */
    setPrompt(project: Project, kind: TaskPromptKind, text: string | null): TaskPrompt[] {
      store.set(project.id, kind, text?.trim() || null);
      const next = prompts(project);
      d.publish({ type: "task_prompts", project_id: project.id, prompts: next });
      return next;
    },
    /**
     * 新しいチャットで頼む。つなぐのは作ったあと・最初の作業の前（beforeRun）にし、最初の作業の文脈からタスクの中身が入るようにする。
     * 確認待ちからのレビュー指摘修正（fix_finding_ids）は、先にコアで対象と状態を保存してから起動する（失敗時は依頼を始めない）。
     * 実行待ち・レビュー待ちなら同じところで実装中・レビュー中へ移し、レビュー時は実際の作業場所を記録する
     */
    async newChat(project: Project, number: number, body: NewTaskChatBody): Promise<NewTaskChatResult> {
      const task = d.service.require(project, number);
      const startingFix = task.state === "confirming" && body.fix_finding_ids !== undefined;
      if (!startingFix && promptKindOf(task.state) === null) throw new Conflict(`${TASK_STATE_LABELS[task.state]}のタスクには頼めません`);
      const reviewMeta = task.state === "review_waiting" || task.state === "reviewing" ? taskReviewGateMeta(project.id, number) : undefined;
      const fixStart = startingFix ? d.edits.startFix(project, number, body.fix_finding_ids ?? [], "user") : null;
      const moving: Promise<unknown>[] = [];
      let chat;
      try {
        chat = await d.startChat(project, {
          prompt: body.text,
          newWorktreeBranch: body.new_worktree_branch,
          worktreePath: body.worktree_path,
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
                  moveTo === "reviewing" ? { workplace } : moveTo === "running" ? { implWorkplace: workplace } : {},
                ),
              );
            } else if (current.state === "running" || current.state === "review_fixing") {
              moving.push(d.edits.recordImplWorkplace(project, number, workplace, { silent: fixStart !== null }));
            } else if (current.state === "reviewing") {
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
     * 確認待ちから既存チャットでレビュー指摘の修正を始める。
     * 先に対象・状態を DB へ仮確定してメッセージを送り、送信成功後に控え・SSE を反映する。送信失敗時は確認待ちと履歴を元に戻す
     */
    async fixInChat(project: Project, number: number, body: FixTaskChatBody): Promise<FixTaskChatResult> {
      const task = d.service.require(project, number);
      if (task.state !== "confirming") throw new Conflict("確認待ちのタスクだけレビュー指摘の修正を始められます");
      const target = d.chatOf(body.chat_id);
      if (!target) throw new NotFound("チャットが見つかりません");
      if (target.project_id !== project.id) throw new Invalid("別のプロジェクトのチャットでは修正を始められません");
      if (target.archived_at !== null) throw new Conflict("アーカイブ済みのチャットでは修正を始められません");
      const started = d.edits.startFix(project, number, body.fix_finding_ids, "user", workplaceOfChat(target));
      try {
        const sent = await d.sendChat(target.id, body.text);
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
     * 新しいワークツリーのブランチの名前の案（task/0095-<英語の短い名前>）。チャットの名前を付けるのと同じく軽い AI に 1 回だけ聞く
     * （押したときだけ。待ち時間と使用枠のため）。案の元はタスクの名前と .md の頭
     */
    async branchName(project: Project, number: number, provider: ProviderId): Promise<TaskBranchNameResult> {
      const task = d.service.require(project, number);
      const ai = d.providers[provider];
      if (!canAsk(ai)) throw new Invalid("この AI にはブランチの名前を聞けません");
      const name = taskNameOf(task.folder);
      const head = d.visible(project) ? await taskNoteHead(d.service.folderPathOf(project, task.folder), name) : null;
      const slug = await askBranchSlug(ai, head === null ? `タスク「${name}」` : `タスク「${name}」\n\n${head}`).catch(asInvalid);
      const branch = aiTaskBranch(task.number, slug);
      if (branch === null) throw new Invalid("AI の答えからブランチの名前を作れませんでした");
      return { branch };
    },
  };
}
