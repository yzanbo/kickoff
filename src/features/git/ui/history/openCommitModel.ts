import type { GitCommit } from "@shared/git/types";

/** 履歴で選ぶよう頼まれたコミット（AI の open_commit。path は詳細で出すファイルで、なければ null） */
export interface OpenCommitRequest {
  hash: string;
  path: string | null;
}

/**
 * 頼まれたコミットをどう選ぶか（wait: 表を読み込み中 / row: 表の行を選ぶ / fetch: 表に読み込んでいないので詳細だけ読んで出す）。
 * 表にないコミット（続きのページ・ブランチからたどれないもの・リポジトリの中のフォルダを変えていないもの）は、続きを読み進めても見つかるとは限らないので詳細だけにする
 */
export function openCommitStep(commits: readonly GitCommit[] | undefined, hash: string): { kind: "wait" } | { kind: "row"; commit: GitCommit } | { kind: "fetch" } {
  if (commits === undefined) return { kind: "wait" };
  const commit = commits.find((c) => c.hash === hash);
  return commit ? { kind: "row", commit } : { kind: "fetch" };
}
