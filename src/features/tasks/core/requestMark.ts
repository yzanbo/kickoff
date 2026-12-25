// 頼むボタンの依頼の印（送信待ちの行の QueuedMessage.gate）の形と読み取り。送る直前の照らし合わせは requestGate.ts
import { formatTaskNumber, TASK_STATES, type TaskState } from "@shared/chat/chatTask";
import type { QueuedMessage, QueueGateMeta } from "@shared/chat/types";
import type { Project } from "@shared/projects/types";
import type { TaskPromptKind } from "@shared/tasks/prompts";
import { recordsImplWorkplace } from "@shared/tasks/startButtons";
import type { TaskStartDraft } from "@shared/tasks/startDraft";
import type { TaskRow } from "./db/tasks";
import type { StartedMove, StartMoveUndo } from "./startMoves";
import type { StoppedWorkPlan } from "./stoppedWorkModel";

export const TASK_REQUEST_GATE_KIND = "task_request";

/** 作業場所を移してから送る予約だけが持つもの（取りやめるのは起動し直したあとかもしれないので、行と一緒に保存する） */
export interface ReservedRequest {
  /** 押したボタン */
  kind: TaskPromptKind;
  /** 取りやめたら戻すもの */
  undo: StartMoveUndo;
  /** 送るときに取り消す、前の作業を頼まれたチャットの止まった作業（なければ null） */
  cancel: StoppedWorkPlan | null;
  /** 取りやめたらポップオーバーへ戻す内容（画面が送らなければ null） */
  draft: TaskStartDraft | null;
}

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
  reserved: ReservedRequest | null;
}

export const isPositiveInt = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v > 0;
const isTaskState = (v: unknown): v is TaskState => (TASK_STATES as readonly unknown[]).includes(v);

/** 送信待ちの行に載せる依頼の印（label は送信待ちの行と、外したときの知らせの呼び名） */
export const taskRequestMeta = (mark: TaskRequestMark): QueueGateMeta => ({
  kind: TASK_REQUEST_GATE_KIND,
  label: `タスク ${formatTaskNumber(mark.task_number)} の依頼`,
  payload: { ...mark },
});

/** 頼むボタンで移した（startMove）依頼の印（draft = 作業場所を移してから送る予約なら、取りやめたらポップオーバーへ戻す内容。予約でなければ undefined） */
export const requestMetaOf = (project: Pick<Project, "id">, kind: TaskPromptKind, { row, request, undo, cancel }: StartedMove, draft: TaskStartDraft | null | undefined): QueueGateMeta =>
  taskRequestMeta({
    project_id: project.id,
    task_id: row.id,
    task_number: row.number,
    request_number: request,
    state: row.state,
    records_workplace: recordsImplWorkplace(kind),
    reserved: draft === undefined ? null : { kind, undo, cancel, draft },
  });

/** 送信待ちの行の依頼の印（印がない・形が合わなければ null。行 ID を入れる前の印も null で、送る直前に古い依頼として外す） */
export function requestMarkOf(message: Pick<QueuedMessage, "gate">): TaskRequestMark | null {
  if (message.gate?.kind !== TASK_REQUEST_GATE_KIND) return null;
  const { project_id, task_id, task_number, request_number, state, records_workplace, reserved } = message.gate.payload;
  if (!isPositiveInt(project_id) || !isPositiveInt(task_id) || !isPositiveInt(task_number) || !isPositiveInt(request_number) || !isTaskState(state)) return null;
  return { project_id, task_id, task_number, request_number, state, records_workplace: records_workplace === true, reserved: (reserved as ReservedRequest | null | undefined) ?? null };
}

/** タスクのいまの依頼か（行 ID・番号が同じで、頼んだときの状態のまま） */
export const isCurrentRequest = (mark: TaskRequestMark, task: Pick<TaskRow, "id" | "request_number" | "state"> | undefined): boolean =>
  task !== undefined && task.id === mark.task_id && task.request_number === mark.request_number && task.state === mark.state;
