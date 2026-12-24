// 完了待ちの純粋な決まりのうち、コアだけが使うもの（「✓ 待ちが終わりました」を出すか・状態を移したら消すか・控えの待ちを入れるか）
import { isClosedState, type TaskState } from "@shared/chat/chatTask";
import { openWaitsOf } from "@shared/chat/chatWaits";
import type { DroppedWait, TaskMoveVia } from "@shared/tasks/types";
import { startsImpl, TASK_WAIT_REASON_MAX, waitLoopOf, waitReasonOf, type TaskWait, type WaitEdge } from "@shared/tasks/waits";
import type { TaskBackup } from "./backupSchema";
import type { TaskRow } from "./db/tasks";

/** 済んでいない相手がいないか（待ちそのものがなければ違う） */
export const allWaitsDone = (state: TaskState, waits: readonly TaskWait[]): boolean => !isClosedState(state) && waits.length > 0 && openWaitsOf({ state, waits }).length === 0;

/**
 * 「✓」を出すか。時刻だけでは決めず、相手のいまの状態も見る（相手が作業に戻っている間は隠れ、完了に戻るとまた出る）
 */
export const showsWaitsEnded = (t: Pick<TaskRow, "state" | "waits_ended_at">, waits: readonly TaskWait[]): boolean => t.waits_ended_at !== null && allWaitsDone(t.state, waits);

/** 状態を移したときに「✓」を消すか（待つ側が完了・取消になった・実装を新しく始めたら、知らせの役目は終わり。ほかの移しでは変えない） */
export const waitsMarkOnMove = (from: TaskState, to: TaskState, via: TaskMoveVia | undefined): Partial<Pick<TaskRow, "waits_ended_at">> =>
  isClosedState(to) || startsImpl(from, to, via) ? { waits_ended_at: null } : {};

/**
 * 控えの待ちを、入れるものと入れないものに分ける（number = 取り込むタスク・edges = もう DB にある待ち）。控えは手で書けるので、DB に入れられない形も来る。
 * 待ちのためにタスクの取り込みは止めない。長い理由は切り、空の理由は「なし」にする
 */
export function splitRestoredWaits(number: number, waits: TaskBackup["waits"], edges: readonly WaitEdge[]): { keep: TaskBackup["waits"]; dropped: DroppedWait[] } {
  const keep: TaskBackup["waits"] = [];
  const dropped: DroppedWait[] = [];
  for (const w of waits) {
    const reason = waitReasonOf(w.reason)?.slice(0, TASK_WAIT_REASON_MAX) ?? null;
    const why =
      w.number === number ? "自分自身は待てません" : keep.some((k) => k.number === w.number) ? "同じ相手が 2 つあります" : waitLoopOf(edges, number, w.number) !== null ? "互いに待ち合う形になります" : null;
    if (why === null) keep.push({ ...w, reason });
    else dropped.push({ target: w.number, reason, why });
  }
  return { keep, dropped };
}
