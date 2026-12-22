// 片付けている途中のタスクと、前回の結果（メモリだけ。アプリを終えたら消え、次に開いたときに残っているものを調べ直す）。
// 片付けている間は、そのタスクの状態・チャットのつながり・削除を断る（refuse を呼ぶのは stateEdits・structure・chats・startMoves）
import { CLOSING_RUNNING_NOTE, type ClosingResult } from "@shared/tasks/closing";
import { Conflict } from "@/foundation/core/errors";
import type { TaskRow } from "@/features/tasks/core/db/tasks";
import { emptyResult } from "./closingModel";

type JobTask = Pick<TaskRow, "id" | "project_id" | "number" | "state" | "state_changed_at">;

/** 前回の結果と、そのときの状態（状態が変わったら、もう出さない） */
interface Kept {
  state: string;
  result: ClosingResult;
}

const stateOf = (t: JobTask): string => `${t.state}@${t.state_changed_at}`;

export type TaskClosingJobs = ReturnType<typeof createClosingJobs>;

/** changed = 途中か結果が変わった（要約を取り直させる） */
export function createClosingJobs(changed: (t: JobTask) => void) {
  const running = new Map<number, ClosingResult>();
  const kept = new Map<number, Kept>();
  let stopping = false;
  return {
    /** 片付けている途中なら断る */
    refuse(taskId: number): void {
      if (running.has(taskId)) throw new Conflict(CLOSING_RUNNING_NOTE);
    },
    /** 片付けを始める（結果を書き足していく形を返す。もう途中なら断る） */
    begin(t: JobTask): ClosingResult {
      if (running.has(t.id)) throw new Conflict(CLOSING_RUNNING_NOTE);
      const result = emptyResult();
      running.set(t.id, result);
      changed(t);
      return result;
    },
    /** 終える（result = 残す結果・null = 全部済んだので前の結果も捨てる・undefined = 何も変えなかったので前の結果のまま） */
    end(t: JobTask, result: ClosingResult | null | undefined): void {
      running.delete(t.id);
      if (result) kept.set(t.id, { state: stateOf(t), result });
      else if (result === null) kept.delete(t.id);
      changed(t);
    },
    /** 状態を移したことで取り消した再開を数える（片付けの中なら、その結果に足す） */
    dropped(t: JobTask, count: number): void {
      if (count === 0) return;
      const now = running.get(t.id);
      if (now) now.dropped += count;
      else kept.set(t.id, { state: stateOf(t), result: { ...emptyResult(), dropped: count } });
    },
    isRunning: (taskId: number): boolean => running.has(taskId),
    /** 前回の結果（途中・状態が変わったあとは null） */
    lastOf(t: JobTask): ClosingResult | null {
      const last = kept.get(t.id);
      return last && !running.has(t.id) && last.state === stateOf(t) ? last.result : null;
    },
    /** アプリを終えるところ（次のものへ進まない） */
    stop: (): void => void (stopping = true),
    stopping: (): boolean => stopping,
  };
}
