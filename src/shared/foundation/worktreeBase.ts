// 新しいワークツリーのブランチの元。画面・下書き・API・AI の予約のどこでも、この形のまま渡す

/** 元: branch = 手元かリモートのブランチ（いつも refs/… の完全な名前。同じ名前のタグと取り違えない）/ commit = 作業場所がブランチから外れているときの、見えていたコミット */
export type WorktreeStart = { kind: "branch"; ref: string } | { kind: "commit"; sha: string };

/** 頼む形: 元から新しく作るか、もうあるブランチをそのまま取り出す（checkout。元は使わない） */
export type WorktreeBase = WorktreeStart | { kind: "checkout" };

/** 元のブランチの、画面と文に出す名前（「main」「origin/main」） */
export function baseRefName(ref: string): string {
  return ref.replace(/^refs\/(heads|remotes)\//, "");
}

/** 元の呼び名（ブランチの名前。ブランチから外れていれば、短くした番号） */
export function worktreeBaseLabel(base: WorktreeStart): string {
  return base.kind === "branch" ? baseRefName(base.ref) : `いまのコミット（${base.sha.slice(0, 9)}）`;
}
