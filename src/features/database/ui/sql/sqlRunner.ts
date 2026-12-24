// SQL のタブの流れ（React に依らない）: 文を 1 つずつ流す・さらに読む・捨てた結果を流し直す・止める。
// コアは、同じタブに次の文が届くと前の文を止める（core/sqlTabs.ts の sql。SQLite はワーカーごと止めるので、ほかのタブの
// コミットしていない変更も消える）。流し直しが利用者の文を止めないよう、1 つのタブから送る文は、いつも 1 つだけにする（lane）
import type { SqlStatement } from "@shared/database/sqlStatements";
import type { DbEngine, DbQueryResult } from "@shared/database/types";
import { errorMessage } from "@shared/foundation/errors";
import type { Serial } from "@shared/foundation/serial";
import { createCell } from "@/foundation/ui/store";
import { skipRest } from "./skipRest";
import { canReadMore, canRestore, evictRuns, replaceRun, type StatementRun } from "./sqlRuns";

/** 流す先（接続と作業場所はタブの途中で替わるので、操作のたびに受け取る） */
export interface SqlTarget {
  projectId: number;
  connectionId: number;
  /** 流す先の印（runPlaceOf。同じ接続でも、つなぎ先を編集すると替わる） */
  place: string;
  /** つなぎ先の印（connectionPlaceOf。頼みに添え、いまの接続と違えばコアが流さない） */
  connectionPlace: string;
  worktree: string | null;
  tabKey: string;
  engine: DbEngine;
}

/** コアとのやり取りと、タブ・接続の印（テストでは偽物を渡す） */
export interface SqlPort {
  /** タブのキーごとに 1 つずつ流す列。部品を作り直しても、前の部品が送った文はまだ流れているので、ウィンドウで 1 つ */
  serial: Serial<string>;
  /** in_transaction は、トランザクションの途中のつもりか（コアは、もう終わっていたら流さない） */
  send(target: SqlTarget, body: { sql: string; write: boolean; offset?: number; in_transaction: boolean }): Promise<DbQueryResult>;
  /** 流している文を止める（失敗しても投げない） */
  cancel(target: SqlTarget): void;
  /** トランザクションの途中かを聞き直して、「コミットしていない」の印をそろえる（失敗しても投げない） */
  refreshPending(target: SqlTarget): Promise<void>;
  /** コミットしていない変更があるか（描いたときの値だと、BEGIN の直後に古い値で流し直しを始めうるので、その場で読む） */
  isPending(tabKey: string): boolean;
  /** 閉じたタブか（閉じたあとに送ると、閉じた接続を開き直してしまう） */
  isClosed(tabKey: string): boolean;
  /** その接続を切った回数（切ったあとに続けて送ると、切った接続をつなぎ直してしまう） */
  cuts(connectionId: number): number;
}

export interface SqlRunState {
  runs: StatementRun[];
  /** 表に出している結果（runs.length なら「メッセージ」） */
  shown: number;
  /** 利用者の操作（前の文が終わるのを待っている間も。null = なし） */
  busy: "run" | "more" | null;
  /** 捨てた結果を流し直しているか */
  restoring: boolean;
}

/** 始めた操作 1 つ（続きを送ってよいかを、始めたときと比べる） */
interface Operation {
  connectionId: number;
  stopped: boolean;
  cuts: number;
}

export function createSqlRunner(port: SqlPort) {
  const state = createCell<SqlRunState>({ runs: [], shown: 0, busy: null, restoring: false });
  const patch = (next: Partial<SqlRunState>) => state.set((s) => ({ ...s, ...next }));
  /** 見ているタブの流す先（null = 裏のタブ・外した部品。流し直さない） */
  let watching: SqlTarget | null = null;
  /** いまの利用者の操作（「さらに読む」の途中に「流す」を押したら、「流す」に替わる） */
  let userOp: Operation | null = null;
  let restoring = false;
  /** 終わっていない操作（［止める］は、流しているものも待っているものも止める） */
  const live = new Set<Operation>();

  const begin = ({ connectionId }: SqlTarget): Operation => {
    const op = { connectionId, stopped: false, cuts: port.cuts(connectionId) };
    live.add(op);
    return op;
  };

  /** 始めてから、止めても接続を切ってもいないか（切ったあとに送ると、つなぎ直して流してしまう） */
  const isLive = (op: Operation) => !op.stopped && op.cuts === port.cuts(op.connectionId);

  /** 前の文が終わるのを待ち、まだ送ってよければ送る（待つ間に止めた・切った・替わった・閉じたなら、送らずに null） */
  const lane = (target: SqlTarget, op: Operation, send: () => Promise<DbQueryResult>, mayStart = () => true): Promise<DbQueryResult | null> =>
    port.serial(target.tabKey, async () => (isLive(op) && !port.isClosed(target.tabKey) && mayStart() ? send() : null));

  /** いま流し直してよいか（コミットしていない変更がある間は待つ。PostgreSQL は、流し直しが失敗するとコミットできなくなる） */
  const mayRestore = (target: SqlTarget) => watching === target && state.get().busy === null && !port.isPending(target.tabKey) && !port.isClosed(target.tabKey);

  /** 捨てた読み取りの文を 1 つ流し直し、済んだら次を見直す */
  const restore = async () => {
    const target = watching;
    if (!target || restoring || !mayRestore(target)) return;
    const run = state.get().runs.find((r) => canRestore(r, target));
    if (!run) return;
    const op = begin(target);
    restoring = true;
    patch({ restoring: true });
    const { sql, write, place } = run;
    let next: StatementRun = run;
    try {
      const result = await lane(
        target,
        op,
        () => port.send(target, { sql, write, in_transaction: false }),
        () => mayRestore(target),
      );
      if (result) next = { sql, write, place, result };
    } catch (e) {
      next = { sql, write, place, ...(op.stopped ? { stopped: true } : { error: errorMessage(e) }) };
    }
    restoring = false;
    // 流し直している間に一覧が替わっていたら、答えは捨てる
    patch({ restoring: false, runs: replaceRun(state.get().runs, run, next) });
    settleOp(op);
  };

  /** 操作が終わったあとの始末と見直し。止めたなら続けない（止めたのに次の文が流れる。遅れて届いた「止める」が次の文に当たりうる） */
  const settleOp = (op: Operation) => {
    live.delete(op);
    if (isLive(op)) void restore();
  };

  const endUserOp = (op: Operation) => {
    if (userOp === op) {
      userOp = null;
      patch({ busy: null });
    }
    settleOp(op);
  };

  return {
    get: state.get,
    subscribe: state.subscribe,
    show: (shown: number) => patch({ shown }),

    /** 文を 1 つずつ流し、失敗・止めた文で止める（残りは「流していません」で並べる）。前の一覧は、送る直前まで残す */
    async execute(target: SqlTarget, statements: readonly SqlStatement[], write: boolean) {
      if (state.get().busy === "run" || statements.length === 0) return;
      const op = begin(target);
      userOp = op;
      patch({ busy: "run" });
      const done: StatementRun[] = [];
      /** 前の文のあとが、トランザクションの途中だったか（消えた知らせが先に届くと印は下りるが、残りの文を外で流さない） */
      let inTransaction: boolean | null = null;
      for (const { text: sql } of statements) {
        const run: StatementRun = { sql, write, place: target.place };
        try {
          const result = await lane(
            target,
            op,
            () => {
              if (done.length === 0) patch({ runs: [], shown: 0 });
              return port.send(target, { sql, write, in_transaction: inTransaction ?? port.isPending(target.tabKey) });
            },
          );
          if (!result) {
            // 前の文の答えと入れ違いに止めた・切った。流していない文が一覧から消えると、流したように見える
            if (done.length > 0) patch({ runs: skipRest(statements, done) });
            break;
          }
          run.result = result;
          inTransaction = result.in_transaction;
        } catch (e) {
          if (op.stopped) run.stopped = true;
          else run.error = errorMessage(e);
        }
        done.push(run);
        const halted = run.error !== undefined || run.stopped === true;
        patch({ runs: halted ? skipRest(statements, done) : [...done], shown: done.length - 1 });
        if (halted) break;
      }
      if (done.some((r) => r.error || r.stopped)) await port.refreshPending(target);
      endUserOp(op);
    },

    /** 「さらに読む」: 同じ文を流し直し、読んだ行の数だけ飛ばして続きを足す（同じ DB で流した、読み取りの文だけ） */
    async more(target: SqlTarget, index: number) {
      const { runs, busy } = state.get();
      const run = runs[index];
      if (!run?.result || busy || !canReadMore(run, target)) return;
      const op = begin(target);
      userOp = op;
      patch({ busy: "more" });
      const { sql, write, result } = run;
      try {
        const page = await lane(
          target,
          op,
          () => port.send(target, { sql, write, offset: result.rows.length, in_transaction: port.isPending(target.tabKey) }),
          () => userOp === op,
        );
        if (page) patch({ runs: replaceRun(state.get().runs, run, { ...run, moreError: undefined, result: { ...page, rows: [...result.rows, ...page.rows], duration_ms: result.duration_ms + page.duration_ms } }) });
      } catch (e) {
        patch({ runs: replaceRun(state.get().runs, run, { ...run, moreError: op.stopped ? "止めました" : errorMessage(e) }) });
        // SQLite は止めるとトランザクションごと消える（印が残ると、消えた変更をコミットできたように見える）
        await port.refreshPending(target);
      }
      endUserOp(op);
    },

    /** 流している文と、待っている操作を止める */
    stop(target: SqlTarget) {
      for (const op of live) op.stopped = true;
      port.cancel(target);
    },

    /** 裏のタブの結果が多すぎるので捨てる */
    evict: () => patch({ runs: evictRuns(state.get().runs) }),

    /** 見ているタブか（流す先。裏のタブなら null）が変わった */
    watch(target: SqlTarget | null) {
      watching = target;
      void restore();
    },

    /** コミット・取り消しのボタンが済んだ */
    resume: () => void restore(),

    /** 部品を外した（利用者の「すべて流す」は最後まで流し、流し直しだけやめる） */
    dispose() {
      watching = null;
    },
  };
}
