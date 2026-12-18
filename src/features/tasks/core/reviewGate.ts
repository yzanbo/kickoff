// レビュー依頼行の送信直前照合ゲート（投入時と送信直前の両方で紐づけ・file 除外・タスク状態・実装作業場所の一致を確認し、開始時に実装後レビュー中へ移して回を始める）
import { formatTaskNumber, TASK_STATE_LABELS } from "@shared/chat/chatTask";
import type { Chat, QueuedMessage, QueueGateMeta } from "@shared/chat/types";
import type { Project } from "@shared/projects/types";
import { canAskReview } from "@shared/tasks/flow";
import type { ReviewWorkplace } from "@shared/tasks/reviews";
import { implWorkplaceUnavailableMessage, matchesImplWorkplace, workplaceOfChat } from "@shared/tasks/workplace";
import { Conflict } from "@/foundation/core/errors";
import type { ChatQueueGate, QueueGateCheck } from "@/features/chat/core/index";
import type { TaskChats } from "./chats";
import type { TaskRow } from "./db/tasks";
import type { TaskEdits } from "./edits";
import type { TaskService } from "./service";
import type { createTaskWorkplaceResolver } from "./workplace";

export const TASK_REVIEW_GATE_KIND = "task_review";

/** 送信待ち行へ載せるタスクレビューゲートの添える情報 */
export function taskReviewGateMeta(projectId: number, taskNumber: number): QueueGateMeta {
  return {
    kind: TASK_REVIEW_GATE_KIND,
    label: `タスク ${formatTaskNumber(taskNumber)} のレビュー`,
    payload: { project_id: projectId, task_number: taskNumber },
  };
}

interface ReviewPayload {
  project_id: number;
  task_number: number;
}

function parseReviewPayload(payload: Record<string, unknown>): ReviewPayload | null {
  const { project_id, task_number } = payload;
  if (typeof project_id !== "number" || !Number.isInteger(project_id) || project_id <= 0) return null;
  if (typeof task_number !== "number" || !Number.isInteger(task_number) || task_number <= 0) return null;
  return { project_id, task_number };
}

export type ReviewVerifyResult =
  | { ok: true; project: Project; task: TaskRow; workplace: ReviewWorkplace }
  | { ok: false; reason: string };

export interface ReviewGateDeps {
  projectOf(id: number): Project | undefined;
  service: Pick<TaskService, "tasks">;
  chats: Pick<TaskChats, "originOf">;
  workplace: ReturnType<typeof createTaskWorkplaceResolver>;
  edits: Pick<TaskEdits, "setState" | "reviews">;
}

/** 投入時照合と送信直前ゲート（ChatQueueGate）をまとめて組み立てる */
export function createTaskReviewGate(d: ReviewGateDeps) {
  /** タスクとチャットの整合（未アーカイブ・同プロジェクト・直結由来かつ非 file・実装後レビューを頼める状態・実装場所一致）を検証する */
  async function verify(project: Project, taskNumber: number, chat: Chat): Promise<ReviewVerifyResult> {
    const task = d.service.tasks.get(project.id, taskNumber);
    if (!task) return { ok: false, reason: "対象のタスクが見つかりません" };
    if (chat.archived_at !== null) return { ok: false, reason: "アーカイブ済みのチャットではレビューを頼めません" };
    if (chat.project_id !== project.id) return { ok: false, reason: "別のプロジェクトのチャットではレビューを頼めません" };
    const linked = d.chats.originOf(chat);
    if (!linked || linked.task.id !== task.id) {
      return { ok: false, reason: "このタスクに紐づいていないチャットではレビューを頼めません" };
    }
    if (linked.origin === "file") {
      return { ok: false, reason: "タスクフォルダ内のノートのチャットにはレビューを頼めません" };
    }
    if (!canAskReview(task.state)) {
      return { ok: false, reason: `タスクが${TASK_STATE_LABELS[task.state]}のためレビューを頼めません` };
    }
    const impl = await d.workplace.resolve(project, task, { fresh: true });
    if (impl.kind === "unavailable") {
      return { ok: false, reason: implWorkplaceUnavailableMessage(impl.reason) };
    }
    if (!matchesImplWorkplace(chat, impl)) {
      return { ok: false, reason: "実装した作業場所と異なるため送信できません" };
    }
    return { ok: true, project, task, workplace: workplaceOfChat(chat) };
  }

  const verifyItem = async (chat: Chat, item: QueuedMessage): Promise<ReviewVerifyResult> => {
    const parsed = item.gate ? parseReviewPayload(item.gate.payload) : null;
    if (!parsed) return { ok: false, reason: "レビュー対象の指定が正しくありません" };
    const project = d.projectOf(parsed.project_id);
    if (!project) return { ok: false, reason: "対象のプロジェクトが見つかりません" };
    return verify(project, parsed.task_number, chat);
  };

  const gate: ChatQueueGate = {
    kind: TASK_REVIEW_GATE_KIND,
    async check(chat: Chat, item: QueuedMessage): Promise<QueueGateCheck> {
      const verdict = await verifyItem(chat, item);
      return verdict.ok ? { ok: true } : { ok: false, reason: verdict.reason };
    },
    async onStart(chat: Chat, item: QueuedMessage): Promise<void> {
      const verdict = await verifyItem(chat, item);
      if (!verdict.ok) throw new Conflict(verdict.reason);
      if (verdict.task.state !== "impl_reviewing") {
        // 送信待ちに入れた［実装後レビューを頼む］の続き（頼むボタンの移し方）
        await d.edits.setState(verdict.project, verdict.task.number, "impl_reviewing", "user", { via: "start" });
      }
      // AI が実際にレビューを始めるのはここなので、ここで回を始める（中断中の回は見ていたものを比べ、進行中なら比べずに続ける）
      await d.edits.reviews.begin(verdict.project, verdict.task.number, "impl", verdict.workplace);
    },
  };

  return { verify, gate };
}
