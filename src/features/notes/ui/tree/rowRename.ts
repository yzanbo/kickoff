// 一覧の行で名前を書いている間の状態の計算（純粋。React を読まない）

/** 名前を書いている行（initial: 書き直してもらうときの、前に書いた名前。round: 書き直すたびに増やして欄を作り直す） */
export interface RowRename {
  path: string;
  initial?: string;
  round: number;
}

/** 行で書いた名前に変えた結果（taken: 同じ名前があったので、書いた名前のまま書き直してもらう） */
export type RowRenameResult = "done" | "taken";

/**
 * path の行の名前の変更が終わったあとの、書いている行。終わるのを待つ間にほかの行を書き始めていれば（now の path が違う）、そのまま残す
 * （先に頼んだ変更が済んだだけで、書きかけの欄を閉じないように）。typed は断られた名前
 */
export function afterRowRename<T extends RowRename>(now: T | null, path: string, result: RowRenameResult, typed: string): T | null {
  if (now?.path !== path) return now;
  return result === "taken" ? { ...now, initial: typed, round: now.round + 1 } : null;
}
