// SQL のタブの、文ごとの結果の一覧と、その計算（React に依らない）
import { isReadOnlyStatement } from "@shared/database/sqlStatements";
import type { DbEngine, DbQueryResult } from "@shared/database/types";

/** 1 つの文を流した結果（失敗したら error。止めたら stopped） */
export interface StatementRun {
  sql: string;
  /** 流したときに書き込む間だったか（「さらに読む」も同じ様子で流す） */
  write: boolean;
  /** 流した接続（替えたあとに、前の接続の文を新しい接続で流さない） */
  connectionId: number;
  result?: DbQueryResult;
  error?: string;
  stopped?: boolean;
  /** 「さらに読む」の失敗 */
  moreError?: string;
  /** 裏のタブの結果が多すぎて捨てた（読み取りの文は戻ったら流し直す） */
  evicted?: boolean;
  /** 前の文が失敗した・止めたので流していない */
  skipped?: boolean;
}

/** 行のある結果を「捨てた」にする（行を返さない文の結果は小さいので残す） */
export const evictRuns = (runs: StatementRun[]): StatementRun[] => runs.map((r) => (r.result && r.result.columns.length > 0 ? { sql: r.sql, write: r.write, connectionId: r.connectionId, evicted: true } : r));

/** いまの接続で、もう一度流してよい文か（同じ接続で流した読み取りの文だけ。書く文は、もう一度書き込んでしまう） */
const canRunAgain = (run: StatementRun, on: { engine: DbEngine; connectionId: number }): boolean => run.connectionId === on.connectionId && isReadOnlyStatement(run.sql, on.engine);

/** 流し直す文か（捨てた結果だけ） */
export const canRestore = (run: StatementRun, on: { engine: DbEngine; connectionId: number }): boolean => run.evicted === true && canRunAgain(run, on);

/** 「さらに読む」ができる文か（同じ文を流し直して続きを足すので、替えた接続では別の DB の行が混ざる） */
export const canReadMore = (run: StatementRun, on: { engine: DbEngine; connectionId: number }): boolean => run.result !== undefined && canRunAgain(run, on);

/** 一覧の中の、from と同じ物だけを to に替える（なければ同じ一覧のまま） */
export const replaceRun = (runs: StatementRun[], from: StatementRun, to: StatementRun): StatementRun[] => (runs.includes(from) ? runs.map((r) => (r === from ? to : r)) : runs);
