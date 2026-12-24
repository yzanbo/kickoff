// 片付けている途中のタスクと、前回の結果（知らせに出す分で、メモリだけ。アプリを終えたら消え、次に開いたときに残っているものを調べ直す。あとで見返す分はタスクの記録にある）。
// 片付けている間は、そのタスクの状態・チャットのつながり・削除を断る（refuse を呼ぶのは stateEdits・structure・chats・startMoves・waitEdits）
import { CLOSING_RUNNING_NOTE, type ClosingResult } from "@shared/tasks/closing";
import type { Clock } from "@/foundation/core/clock";
import { Conflict } from "@/foundation/core/errors";
import { settleWork } from "@/foundation/core/lingering";
import type { TaskRow } from "@/features/tasks/core/db/tasks";
import { emptyResult } from "./closingModel";

type JobTask = Pick<TaskRow, "id" | "project_id" | "number" | "state" | "state_changed_at">;

/** 途中の片付け（ended = 済んだ。失敗でも） */
interface Running {
  result: ClosingResult;
  ended: Promise<void>;
  finish(): void;
}

/** 前回の結果と、そのときの状態（状態が変わったら、もう出さない） */
interface Kept {
  state: string;
  result: ClosingResult;
}

const stateOf = (t: JobTask): string => `${t.state}@${t.state_changed_at}`;

export type TaskClosingJobs = ReturnType<typeof createClosingJobs>;

/** changed = 途中か結果が変わった（要約を取り直させる） */
export function createClosingJobs(changed: (t: JobTask) => void, clock: Pick<Clock, "sleep">) {
  const running = new Map<number, Running>();
  const kept = new Map<number, Kept>();
  let stopping = false;
  const count = () => running.size;
  return {
    /** 片付けている途中なら断る */
    refuse(taskId: number): void {
      if (running.has(taskId)) throw new Conflict(CLOSING_RUNNING_NOTE);
    },
    /** 片付けを始める（結果を書き足していく形を返す。もう途中なら断る） */
    begin(t: JobTask): ClosingResult {
      if (running.has(t.id)) throw new Conflict(CLOSING_RUNNING_NOTE);
      const result = emptyResult();
      let finish = () => {};
      const ended = new Promise<void>((resolve) => (finish = resolve));
      running.set(t.id, { result, ended, finish });
      changed(t);
      return result;
    },
    /** 終える（result = 残す結果・null = 全部済んだので前の結果も捨てる・undefined = 何も変えなかったので前の結果のまま） */
    end(t: JobTask, result: ClosingResult | null | undefined): void {
      const job = running.get(t.id);
      running.delete(t.id);
      if (result) kept.set(t.id, { state: stateOf(t), result });
      else if (result === null) kept.delete(t.id);
      changed(t);
      job?.finish();
    },
    /** 状態を移したことで取り消した再開を数える（片付けの中なら、その結果に足す）。片付けの外の結果になったら返す（記録に残すのは呼ぶ側。片付けの中のものは、片付けの記録に入る） */
    dropped(t: JobTask, count: number): ClosingResult | null {
      if (count === 0) return null;
      const now = running.get(t.id);
      if (now) {
        now.result.dropped += count;
        return null;
      }
      const result = { ...emptyResult(), dropped: count };
      kept.set(t.id, { state: stateOf(t), result });
      return result;
    },
    isRunning: (taskId: number): boolean => running.has(taskId),
    /** 前回の結果（途中・状態が変わったあとは null） */
    lastOf(t: JobTask): ClosingResult | null {
      const last = kept.get(t.id);
      return last && !running.has(t.id) && last.state === stateOf(t) ? last.result : null;
    },
    /** アプリを終えるときに待つ途中の片付け: 次のものへは進ませず、いま消しているものが済むまで待つ（途中で切れると、消えたのに状態も結果も残らない） */
    lingering: {
      count,
      settle: async (): Promise<void> => {
        stopping = true;
        await settleWork(clock, { count, pending: () => [...running.values()].map((j) => j.ended) });
      },
    },
    /** アプリを終えるところか */
    stopping: (): boolean => stopping,
  };
}
