// ブランチの記録の書き替えの決まり（純粋な関数）。読めなかったもの・消えた設定で、前に分かっていたことを消さない
import type { TaskBranchRecord } from "@/features/tasks/core/db/taskBranches";

/** Git から読んだブランチのいまの様子 */
export interface BranchReading {
  name: string;
  /** 先のコミット（null = 読めなかった。ほかの欄も読めていないので、分かるのは名前だけ） */
  tip: string | null;
  /** 追いかけ先（設定がなければ null） */
  tracking: { remote: string; branch: string } | null;
  /** GitHub 側の相手のリポジトリ（「ホスト/持ち主/名前」。GitHub でなければ null） */
  repo: string | null;
}

/**
 * 書く行（書き替えることがなければ null）。名前だけのときは前の行をそのまま残す。追いかけ先の設定だけが消えていたら（リモートのブランチを消した・
 * 設定を外した）、先だけを新しくし、GitHub 側を探す手がかりになる前の追いかけ先とリポジトリは残す
 */
export function nextRecord(before: TaskBranchRecord | undefined, read: BranchReading, at: string): TaskBranchRecord | null {
  if (before && read.tip === null) return null;
  const kept = before && before.remote !== null && read.tracking === null ? before : null;
  const next: TaskBranchRecord = {
    name: read.name,
    tip: read.tip,
    remote: kept ? kept.remote : (read.tracking?.remote ?? null),
    remote_branch: kept ? kept.remote_branch : (read.tracking?.branch ?? null),
    remote_repo: kept ? kept.remote_repo : read.repo,
    recorded_at: at,
  };
  const same = before && before.tip === next.tip && before.remote === next.remote && before.remote_branch === next.remote_branch && before.remote_repo === next.remote_repo;
  return same ? null : next;
}

/**
 * 記録した先と、いまの先の違い。added = 記録した先の子孫で、記録した先がまだ取り込まれていない（続きの作業）。
 * other = 履歴が分かれているか、記録した先がもう取り込まれている（同じ名前で始めた別の作業かもしれない）。unknown = 記録か先を読めない
 */
export type BranchDrift = "same" | "added" | "other" | "unknown";

/** 違いを決める（facts は、2 つの先が違うときだけ聞く。null = 記録した先のコミットが見つからない） */
export function driftOf(recorded: string | null, now: string | null, facts: { descends: boolean; merged: boolean } | null): BranchDrift {
  if (recorded === null || now === null) return "unknown";
  if (recorded === now) return "same";
  if (facts === null) return "unknown";
  return facts.descends && !facts.merged ? "added" : "other";
}
