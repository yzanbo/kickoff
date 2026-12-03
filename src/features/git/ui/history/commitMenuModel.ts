// 履歴のコミットの右クリックのメニュー（CommitMenu）の計算: 押せない理由・そのコミットを指すブランチ・書き直せるか・コピーする文・含まれているブランチの文
import type { GitCommit, GitCommitContains, GitOperation, GitRefs } from "@shared/git/types";

/** メニューの出し分けに使う、いまの様子 */
export interface CommitMenuState {
  /** いまのブランチ（ブランチから外れていれば null） */
  current: string | null;
  /** 途中の操作（なければ null） */
  operation: GitOperation | null;
  refs: GitRefs | undefined;
}

/** 途中の操作の間に押せない項目の説明（コアも同じ理由で断る） */
export const OPERATION_BLOCKED = "マージ・リベースなどの途中です（ツールパネルの変更で、取りやめるか続けるかを決めてから）";

/** コミットの短い番号（表の列と同じ 7 文字） */
export const shortHash = (hash: string) => hash.slice(0, 7);

/** そのコミットを指す手元のブランチと、チェックアウトできない理由（いまのブランチ・ほかの作業場所で取り出している。できれば null） */
export function commitBranches(commit: Pick<GitCommit, "hash">, refs: GitRefs | undefined): { name: string; blocked: string | null }[] {
  return (refs?.branches ?? [])
    .filter((b) => b.hash === commit.hash)
    .map((b) => ({ name: b.name, blocked: b.current ? "いまのブランチです" : b.worktree ? `「${b.worktree}」で取り出しています` : null }));
}

/** マージ・リベースできない理由（できれば null） */
export function mergeBlocked(state: CommitMenuState): string | null {
  if (!state.current) return "ブランチから外れています（ブランチをチェックアウトしてから）";
  return state.operation ? OPERATION_BLOCKED : null;
}

/** チェリーピック・リバート・リセットできない理由（できれば null） */
export function commitOpBlocked(state: CommitMenuState): string | null {
  return state.operation ? OPERATION_BLOCKED : null;
}

/** いまのブランチの最新のコミットか（「メッセージを書き直す…」を出すのはこれだけ。ブランチから外れているときは出さない） */
export function isCurrentTip(commit: Pick<GitCommit, "hash">, state: CommitMenuState): boolean {
  return state.current !== null && state.refs?.branches.find((b) => b.current)?.hash === commit.hash;
}

/** 「情報をコピー」の文（SHA・作者・日時・件名を 1 行ずつ。日時は git の ISO の形のまま） */
export function commitInfoText(commit: Pick<GitCommit, "hash" | "author" | "email" | "date" | "subject">): string {
  return [`SHA: ${commit.hash}`, `作者: ${commit.author} <${commit.email}>`, `日時: ${commit.date}`, `件名: ${commit.subject}`].join("\n");
}

/** 「含まれているブランチ・タグ」のダイアログの本文（種類ごとに見出しと 1 行ずつ。どこにもなければそう書く） */
export function containsText(contains: GitCommitContains): string {
  const groups: [string, string[]][] = [
    ["ブランチ", contains.branches],
    ["リモートのブランチ", contains.remotes],
    ["タグ", contains.tags],
  ];
  const shown = groups.filter(([, names]) => names.length > 0).map(([label, names]) => `${label}（${names.length}）\n${names.map((n) => `・${n}`).join("\n")}`);
  return shown.length > 0 ? shown.join("\n\n") : "どのブランチ・タグにも含まれていません（退避や、たどれなくなったコミットです）。";
}
