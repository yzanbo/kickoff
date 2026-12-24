// SQL のタブの流れ（React に依らない）: 文を 1 つずつ流す・さらに読む・捨てた結果を流し直す・止める
import type { SqlStatement } from "@shared/database/sqlStatements";
import type { DbEngine, DbQueryResult } from "@shared/database/types";
import { errorMessage } from "@shared/foundation/errors";
import { createCell } from "@/foundation/ui/store";
import { skipRest } from "./skipRest";
import { canRestore, evictRuns, replaceRun, type StatementRun } from "./sqlRuns";

/** 流す先（接続と作業場所はタブの途中で替わるので、操作のたびに受け取る） */
export interface SqlTarget {
  projectId: number;
  connectionId: number;
  worktree: string | null;
  tabKey: string;
  engine: DbEngine;
}

/** コアとのやり取り（テストでは偽物を渡す） */
export interface SqlPort {
  send(target: SqlTarget, body: { sql: string; write: boolean; offset?: number }): Promise<DbQueryResult>;
  /** 流している文を止める（失敗しても投げない） */
  cancel(target: SqlTarget): void;
  /** トランザクションの途中かを聞き直して、「コミットしていない」の印をそろえる（失敗しても投げない） */
  refreshPending(target: SqlTarget): Promise<void>;
}

export interface SqlRunState {
  runs: StatementRun[];
  /** 表に出している結果（runs.length なら「メッセージ」） */
  shown: number;
  running: boolean;
  loadingMore: boolean;
}

export function createSqlRunner(port: SqlPort) {
  const state = createCell<SqlRunState>({ runs: [], shown: 0, running: false, loadingMore: false });
  const patch = (next: Partial<SqlRunState>) => state.set((s) => ({ ...s, ...next }));
  let stopRequested = false;
  let restoring = false;

  return {
    get: state.get,
    subscribe: state.subscribe,
    show: (shown: number) => patch({ shown }),

    /** 文を 1 つずつ流し、失敗・止めた文で止める（残りは「流していません」で並べる） */
    async execute(target: SqlTarget, statements: readonly SqlStatement[], write: boolean) {
      if (state.get().running || statements.length === 0) return;
      stopRequested = false;
      patch({ running: true, runs: [], shown: 0 });
      const done: StatementRun[] = [];
      for (const s of statements) {
        if (stopRequested) break;
        const run: StatementRun = { sql: s.text, write };
        try {
          run.result = await port.send(target, { sql: s.text, write });
        } catch (e) {
          if (stopRequested) run.stopped = true;
          else run.error = errorMessage(e);
        }
        done.push(run);
        patch({ runs: skipRest(statements, done, write), shown: done.length - 1 });
        if (run.error || run.stopped) break;
      }
      if (done.some((r) => r.error || r.stopped)) await port.refreshPending(target);
      patch({ running: false });
    },

    /** 「さらに読む」: 同じ文を流し直し、読んだ行の数だけ飛ばして続きを足す（読み取りの文だけ） */
    async more(target: SqlTarget, index: number) {
      const { runs, running, loadingMore } = state.get();
      const run = runs[index];
      if (!run?.result || running || loadingMore) return;
      patch({ loadingMore: true });
      const { result } = run;
      let next: StatementRun;
      try {
        const page = await port.send(target, { sql: run.sql, write: run.write, offset: result.rows.length });
        next = { ...run, moreError: undefined, result: { ...page, rows: [...result.rows, ...page.rows], duration_ms: result.duration_ms + page.duration_ms } };
      } catch (e) {
        next = { ...run, moreError: errorMessage(e) };
      }
      patch({ runs: replaceRun(state.get().runs, run, next), loadingMore: false });
    },

    stop(target: SqlTarget) {
      stopRequested = true;
      port.cancel(target);
    },

    /** 裏のタブの結果が多すぎるので捨てる */
    evict: () => patch({ runs: evictRuns(state.get().runs) }),

    /** 捨てた読み取りの文を流し直す */
    async restore(target: SqlTarget) {
      const { runs, running, loadingMore } = state.get();
      if (running || loadingMore || restoring || !runs.some((r) => canRestore(r, target.engine))) return;
      restoring = true;
      const next: StatementRun[] = [];
      for (const r of runs) {
        if (!canRestore(r, target.engine)) {
          next.push(r);
          continue;
        }
        try {
          next.push({ sql: r.sql, write: r.write, result: await port.send(target, { sql: r.sql, write: r.write }) });
        } catch (e) {
          next.push({ sql: r.sql, write: r.write, error: errorMessage(e) });
        }
      }
      patch({ runs: next });
      restoring = false;
    },
  };
}
