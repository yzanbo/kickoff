// 頼むボタンの依頼の印（送信待ちの行の QueuedMessage.gate。タスクの行 ID と番号・依頼の番号・頼んだときの状態）と、送る直前の照らし合わせ（chat の ChatQueueGate）。
// 送る直前に、印の行 ID と番号がタスクのいまのものと同じで、状態が頼んだときのままかを確かめ、合わなければ chat が送信待ちから外して知らせを残す
// （保留しない: 番号は戻らないので、待っても送れる時が来ず、送信待ちの後ろまで止まるため）。実装後レビューの依頼は reviewCheck.ts も通す。
// レビュー中（仕様・実装後）の依頼は、送るとき（onStart）に回を始める。
// 人が送信待ちから消した依頼は、いまの依頼のときだけ作業を頼まれたチャットを空にする（workerEdits.ts の releaseRequest）
import { formatTaskNumber, TASK_STATES, type TaskState } from "@shared/chat/chatTask";
import type { Chat, QueuedMessage, QueueGateMeta } from "@shared/chat/types";
import type { Project } from "@shared/projects/types";
import { droppedRequestNotice, STALE_REQUEST_REASON, staleRequestNotice } from "@shared/tasks/requests";
import { reviewingSideOf } from "@shared/tasks/reviews";
import { workplaceOfChat } from "@shared/tasks/workplace";
import { Conflict } from "@/foundation/core/errors";
import type { ChatQueueGate, QueueGateAt, QueueGateCheck } from "@/features/chat/core/index";
import type { TaskEdits } from "./edits";
import type { TaskReviewCheck } from "./reviewCheck";
import type { TaskService } from "./service";

const TASK_REQUEST_GATE_KIND = "task_request";

/** 依頼の番号を入れる前の印（実装後レビューの依頼だけに付けていた）。送信待ちに残っていたら、照らし合わせる番号がないので古い依頼として外す */
const LEGACY_REVIEW_GATE_KIND = "task_review";

/** 依頼の印（どのタスクの何番の依頼か・頼んだときの状態 = 頼むボタンで移したあとの状態） */
export interface TaskRequestMark {
  project_id: number;
  /**
   * タスクの行 ID（タスクを消してゴミ箱から戻し、取り込み直すと変わる。新しい行は依頼の番号を 1 から振り直すので、タスクの番号と依頼の番号だけでは、
   * 送信待ちに残った前の行の依頼を、新しいタスクのいまの依頼と見分けられない）
   */
  task_id: number;
  task_number: number;
  request_number: number;
  state: TaskState;
  /** 送るときの作業場所を、実装の作業場所として記録する（予約した先へ移ってから送ることがあるので、頼んだときの場所では決まらない） */
  records_workplace: boolean;
}

const isPositiveInt = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v > 0;
const isTaskState = (v: unknown): v is TaskState => (TASK_STATES as readonly unknown[]).includes(v);

/** 送信待ちの行に載せる依頼の印（label は送信待ちの行と、外したときの知らせの呼び名） */
export const taskRequestMeta = (mark: TaskRequestMark): QueueGateMeta => ({
  kind: TASK_REQUEST_GATE_KIND,
  label: `タスク ${formatTaskNumber(mark.task_number)} の依頼`,
  payload: { ...mark },
});

/** 送信待ちの行の依頼の印（印がない・形が合わなければ null。行 ID を入れる前の印も null で、送る直前に古い依頼として外す） */
export function requestMarkOf(message: Pick<QueuedMessage, "gate">): TaskRequestMark | null {
  if (message.gate?.kind !== TASK_REQUEST_GATE_KIND) return null;
  const { project_id, task_id, task_number, request_number, state, records_workplace } = message.gate.payload;
  if (!isPositiveInt(project_id) || !isPositiveInt(task_id) || !isPositiveInt(task_number) || !isPositiveInt(request_number) || !isTaskState(state)) return null;
  return { project_id, task_id, task_number, request_number, state, records_workplace: records_workplace === true };
}

type Dropped = Extract<QueueGateCheck, { ok: false }>;

export interface TaskRequestGateDeps {
  projectOf(id: number): Project | undefined;
  service: Pick<TaskService, "tasks">;
  review: TaskReviewCheck;
  edits: Pick<TaskEdits, "reviews" | "releaseRequest" | "recordImplWorkplace">;
}

/** 依頼の印の照らし合わせ（chat.api.registerQueueGate で登録する。番号のない古い印のぶんも返す） */
export function createTaskRequestGates(d: TaskRequestGateDeps): ChatQueueGate[] {
  /** 古い依頼として外す（知らせにはタスクの番号を出す。古い印の番号も読む） */
  const stale = (item: QueuedMessage): Dropped => {
    const n = item.gate?.payload.task_number;
    return { ok: false, reason: STALE_REQUEST_REASON, notice: staleRequestNotice(isPositiveInt(n) ? n : null) };
  };

  /** 送る直前の照らし合わせ（行 ID・番号と状態。実装後レビューの依頼は、つながり・作業場所も。作業場所は place = そのとき動く所で見る） */
  async function verify(chat: Chat, item: QueuedMessage, place: Pick<QueueGateAt, "worktree_path">): Promise<{ ok: true; project: Project; mark: TaskRequestMark } | Dropped> {
    const mark = requestMarkOf(item);
    const project = mark ? d.projectOf(mark.project_id) : undefined;
    const task = mark && project ? d.service.tasks.get(project.id, mark.task_number) : undefined;
    if (!mark || !project || !task || task.id !== mark.task_id || task.request_number !== mark.request_number || task.state !== mark.state) return stale(item);
    if (mark.state !== "impl_reviewing") return { ok: true, project, mark };
    const review = await d.review.verify(project, mark.task_number, { ...chat, worktree_path: place.worktree_path }, "send");
    return review.ok ? { ok: true, project, mark } : { ok: false, reason: review.reason, notice: droppedRequestNotice(mark.task_number, review.reason) };
  }

  const gate: ChatQueueGate = {
    kind: TASK_REQUEST_GATE_KIND,
    async check(chat, item, at) {
      const verdict = await verify(chat, item, at);
      return verdict.ok ? { ok: true } : verdict;
    },
    async onStart(chat, item) {
      const verdict = await verify(chat, item, chat);
      if (!verdict.ok) throw new Conflict(verdict.reason);
      if (verdict.mark.records_workplace) await d.edits.recordImplWorkplace(verdict.project, verdict.mark.task_number, workplaceOfChat(chat));
      // 状態は頼んだときに移してあるので移さない。AI が実際にレビューを始めるのはここなので、ここでその側の回を始める
      // （押したときでなく送るときに比べるのは、送信待ちのあいだに直した分も見るため。中断中の回は見ていたものを比べ、進行中なら比べずに続ける）
      const side = reviewingSideOf(verdict.mark.state);
      if (side !== null) await d.edits.reviews.begin(verdict.project, verdict.mark.task_number, side, workplaceOfChat(chat));
    },
    onRemoved(item) {
      const mark = requestMarkOf(item);
      const project = mark ? d.projectOf(mark.project_id) : undefined;
      if (mark && project) d.edits.releaseRequest(project, mark);
    },
  };
  const legacy: ChatQueueGate = { kind: LEGACY_REVIEW_GATE_KIND, check: async (_chat, item) => stale(item) };
  return [gate, legacy];
}
