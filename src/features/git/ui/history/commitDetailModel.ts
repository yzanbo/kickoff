// 履歴の下の詳細の見方の計算（比べる両端と履歴の見方の行の文・最初に出すファイル・ファイル全体を出せないときの文）
import type { GitCommit, GitFileAt, GitFileChange } from "@shared/git/types";
import { shortHash } from "./commitMenuModel";

/** 比べる両端（from が古い側。to が null なら、コミットしていない変更も含むいまの作業場所） */
export interface CompareTarget {
  from: GitCommit;
  to: GitCommit | null;
}

/** 選んだ 2 つ（表の並び = 新しい順）を、古い方 → 新しい方の比べる両端にする */
export const compareOfPair = ([newer, older]: readonly [GitCommit, GitCommit]): CompareTarget => ({ from: older, to: newer });

/** 履歴の見方の行に出す、何と何を比べているか */
export function compareTitle({ from, to }: CompareTarget): string {
  const side = (c: GitCommit) => `${shortHash(c.hash)}「${c.subject}」`;
  return to ? `${side(from)} → ${side(to)}` : `${side(from)} → いまの作業場所（コミットしていない変更も含む）`;
}

/** 最初に出すファイル（want のパスがあればそれ、なければ 1 つ目。まだ読んでいなければ undefined） */
export function pickDetailFile(files: readonly GitFileChange[] | undefined, want: string | undefined): GitFileChange | undefined {
  return (want === undefined ? undefined : files?.find((f) => f.path === want)) ?? files?.[0];
}

/** 詳細の右側の出し方（diff: 差分 / file: そのコミットのときのファイルの中身全体） */
export const COMMIT_DETAIL_VIEWS = ["diff", "file"] as const;
export type CommitDetailView = (typeof COMMIT_DETAIL_VIEWS)[number];
export const COMMIT_DETAIL_VIEW_LABELS: Record<CommitDetailView, string> = {
  diff: "差分",
  file: "ファイル全体",
};

/** ファイル全体を出せないときの文（出せるなら null）。そのコミットにないのは、そのコミットまでに消したファイル */
export function fileAtMessage(at: GitFileAt): string | null {
  if (!at.exists) return "このコミットのときにはないファイル（消したファイル）なので、中身はありません。";
  if (at.binary) return "バイナリのファイルなので、中身は表示できません。";
  if (at.truncated) return "大きい（1MB を超える）ため、中身は表示できません。";
  return null;
}
