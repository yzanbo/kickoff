// 実装後レビューの依頼の照らし合わせとゲート（頼むときと送る直前の両方で、つながり・ファイルのチャットでないこと・タスクの状態・実装した作業場所を確かめる）。
// 状態は頼んだとき（送信待ちに入れたときも）に頼むボタンで実装後レビュー中へ移しておき、ゲートは送る直前に、まだ実装後レビュー中のときだけ通して回を始める
import { formatTaskNumber, TASK_STATE_LABELS } from "@shared/chat/chatTask";
import type { Chat, QueuedMessage, QueueGateMeta } from "@shared/chat/types";
import type { Project } from "@shared/projects/types";
import type { ReviewWorkplace } from "@shared/tasks/reviews";
import { startButtonOf } from "@shared/tasks/startButtons";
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

/** 送信待ちの行に付いたタスクの印（どのタスクの依頼か。いまはレビューの依頼のゲートだけが持つ。なければ null） */
export const queuedTaskOf = (message: Pick<QueuedMessage, "gate">): ReviewPayload | null =>
  message.gate?.kind === TASK_REVIEW_GATE_KIND ? parseReviewPayload(message.gate.payload) : null;

export type ReviewVerifyResult =
  | { ok: true; project: Project; task: TaskRow; workplace: ReviewWorkplace }
  | { ok: false; reason: string };

export interface ReviewGateDeps {
  projectOf(id: number): Project | undefined;
  service: Pick<TaskService, "tasks">;
  chats: Pick<TaskChats, "originOf">;
  workplace: ReturnType<typeof createTaskWorkplaceResolver>;
  edits: Pick<TaskEdits, "reviews">;
}

/**
 * いつ照らし合わせるか（ask = 頼むとき: 実装後レビューを頼むボタンのある状態（実装後レビュー待ち・実装後レビュー修正済みと、［続ける］の実装後レビュー中）。
 * send = 送る直前: 実装後レビュー中だけ（頼んだときに移しておくので、人が戻したあとで古い依頼が回を始めないように））
 */
export type ReviewVerifyWhen = "ask" | "send";

/** 投入時照合と送信直前ゲート（ChatQueueGate）をまとめて組み立てる */
export function createTaskReviewGate(d: ReviewGateDeps) {
  /** タスクとチャットの整合（未アーカイブ・同プロジェクト・直結由来かつ非 file・いつ照らし合わせるかに合う状態・実装場所一致）を検証する */
  async function verify(project: Project, taskNumber: number, chat: Chat, when: ReviewVerifyWhen): Promise<ReviewVerifyResult> {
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
    if (when === "ask" ? startButtonOf(task.state, "review") === null : task.state !== "impl_reviewing") {
      return { ok: false, reason: `タスクが${TASK_STATE_LABELS[task.state]}のため${when === "ask" ? "レビューを頼めません" : "レビューの依頼を送れません"}` };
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
    return verify(project, parsed.task_number, chat, "send");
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
      // 状態は頼んだときに移してあるので移さない。AI が実際にレビューを始めるのはここなので、ここで回を始める
      // （中断中の回は見ていたものを比べ、進行中なら比べずに続ける）
      await d.edits.reviews.begin(verdict.project, verdict.task.number, "impl", verdict.workplace);
    },
  };

  return { verify, gate };
}
