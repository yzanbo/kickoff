/**
 * 右クリックしたブランチ・タグ（branch = 手元のブランチ / remote = リモートのブランチ "origin/main" / tag = タグ）。
 * worktree は左の一覧のワークツリーの行から開いたとき、そのワークツリーのフォルダ（メニューにワークツリーの項目も出す）
 */
export type RefTarget = { kind: "branch" | "remote" | "tag"; name: string; worktree?: string };

const PREFIXES = { branch: "refs/heads/", remote: "refs/remotes/", tag: "refs/tags/" } as const;

/** git に渡す完全な名前（refs/ で始まらない短い名前を、型で断る） */
export type FullRef = `refs/${string}`;

/**
 * git に渡す完全な名前。マージ・リベース・作る元に短い名前を渡すと、同じ名前のタグや「origin/x」という手元のブランチがあるとき、
 * 選んだものと違うものを git が使う
 */
export const fullRefOf = ({ kind, name }: Pick<RefTarget, "kind" | "name">): FullRef => `${PREFIXES[kind]}${name}`;

/** コミットのブランチ・タグ（GitCommit の refs の 1 つ）が、手元のブランチ・リモートのブランチ・タグのどれか。HEAD そのもの・リモートの HEAD・退避などは null */
export function refTargetOf(ref: string): RefTarget | null {
  const full = ref.replace(/^(HEAD -> |tag: )/, "");
  for (const kind of ["branch", "remote", "tag"] as const) {
    if (!full.startsWith(PREFIXES[kind])) continue;
    const name = full.slice(PREFIXES[kind].length);
    return kind === "remote" && name.endsWith("/HEAD") ? null : { kind, name };
  }
  return null;
}
