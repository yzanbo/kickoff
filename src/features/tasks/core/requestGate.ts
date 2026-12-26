// 頼むボタンの依頼の印（送信待ちの行の QueuedMessage.gate。タスクの行 ID と番号・依頼の番号・頼んだときの状態）と、送る直前の照らし合わせ（chat の ChatQueueGate）。
// 送る直前に、印の行 ID と番号がタスクのいまのものと同じで、状態が頼んだときのままかを確かめ、合わなければ chat が送信待ちから外して知らせを残す
// （保留しない: 番号は戻らないので、待っても送れる時が来ず、送信待ちの後ろまで止まるため。置き場をいま使えないだけなら、送信待ちに戻して止める）。実装後レビューの依頼は reviewCheck.ts も通す。
// レビュー中（仕様・実装後）の依頼は、送るとき（onStart）に回を始める。
// 作業場所を移してから送る予約は、頼んだチャットをほかのタスクから外す・前の作業を頼まれたチャットの止まった作業を取り消すのも送るとき（takeWorker）にし、
// 取りやめたら、頼む前の状態へ戻してポップオーバーの内容も戻す。戻さずに外れるなら、遅らせていた取り消しをそのとき行う（onCancelled）。
// 人が送信待ちから消した依頼は、いまの依頼のときだけ作業を頼まれたチャットを空にする（workerEdits.ts の releaseRequest）
import { chatName, type Chat, type QueuedMessage } from "@shared/chat/types";
import type { Project } from "@shared/projects/types";
import { droppedRequestNotice, heldRequestNotice, STALE_REQUEST_REASON, staleRequestNotice } from "@shared/tasks/requests";
import { reviewingSideOf } from "@shared/tasks/reviews";
import { workplaceOfChat } from "@shared/tasks/workplace";
import { Conflict } from "@/foundation/core/errors";
import type { ChatQueueGate, QueueGateAt, QueueGateCheck } from "@/features/chat/core/index";
import type { TaskEdits } from "./edits";
import { isCurrentRequest, isPositiveInt, requestMarkOf, TASK_REQUEST_GATE_KIND, type TaskRequestMark } from "./requestMark";
import type { TaskReviewCheck } from "./reviewCheck";
import type { TaskService } from "./service";

/** 依頼の番号を入れる前の印（実装後レビューの依頼だけに付けていた）。送信待ちに残っていたら、照らし合わせる番号がないので古い依頼として外す */
const LEGACY_REVIEW_GATE_KIND = "task_review";

type Dropped = Extract<QueueGateCheck, { ok: false }>;

export interface TaskRequestGateDeps {
  projectOf(id: number): Project | undefined;
  service: Pick<TaskService, "tasks" | "locks">;
  review: TaskReviewCheck;
  edits: Pick<TaskEdits, "reviews" | "releaseRequest" | "recordImplWorkplace" | "takeWorker" | "reservedGone">;
  chatOf(chatId: number): Chat | undefined;
  /** タスクの置き場をいま使えない理由（使えるなら null） */
  heldReason(projectId: number): string | null;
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
    if (!mark || !project || !isCurrentRequest(mark, task)) return stale(item);
    const held = d.heldReason(project.id);
    if (held !== null) return { ok: false, reason: held, notice: heldRequestNotice(mark.task_number, held), hold: true };
    if (mark.state !== "impl_reviewing") return { ok: true, project, mark };
    const review = await d.review.verify(project, mark.task_number, { ...chat, worktree_path: place.worktree_path }, "send");
    return review.ok ? { ok: true, project, mark } : { ok: false, reason: review.reason, notice: droppedRequestNotice(mark.task_number, review.reason) };
  }

  /** 予約して頼んだタスクの、前の作業を頼まれたチャット（かその子孫）が、また作業している（送ると 2 つのチャットが同じタスクを進める。ほかのタスクの作業なら数えない） */
  const busyBefore = (chat: Chat, { task_id, reserved }: TaskRequestMark): string | null => {
    const worker = reserved?.cancel?.worker ?? null;
    if (worker === null || worker === chat.id || d.service.tasks.workedBy([worker]).some((t) => t.id !== task_id)) return null;
    const before = d.chatOf(worker);
    return before && d.service.locks.familyOf(worker).some((id) => id !== chat.id && d.service.locks.busy(id)) ? chatName(before, "ui") : null;
  };

  const gate: ChatQueueGate = {
    kind: TASK_REQUEST_GATE_KIND,
    async check(chat, item, at) {
      const verdict = await verify(chat, item, at);
      if (!verdict.ok) return verdict;
      const busy = at.when === "send" ? busyBefore(chat, verdict.mark) : null;
      if (busy === null) return { ok: true };
      const reason = `前に頼んだチャット「${busy}」が、このタスクの作業をしています。終わってから送ってください`;
      return { ok: false, reason, notice: reason, keep: true };
    },
    async onStart(chat, item) {
      const verdict = await verify(chat, item, chat);
      if (!verdict.ok) throw new Conflict(verdict.reason);
      d.edits.takeWorker(verdict.mark, chat.id);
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
    onCancelled(item, why) {
      const mark = requestMarkOf(item);
      const project = mark ? d.projectOf(mark.project_id) : undefined;
      return mark?.reserved && project ? d.edits.reservedGone(project, mark, mark.reserved, why) : undefined;
    },
  };
  const legacy: ChatQueueGate = { kind: LEGACY_REVIEW_GATE_KIND, check: async (_chat, item) => stale(item) };
  return [gate, legacy];
}
