// コミットのメッセージの書きかけのキー（純粋）: 「プロジェクト:ワークツリーのフォルダ」（本体は空。土台の workplaceKey と同じ形）

/** そのプロジェクトのワークツリー（本体でない）の書きかけのキーなら、そのワークツリーのフォルダ（ほかは null） */
function worktreeOf(key: string, projectId: number): string | null {
  const head = `${projectId}:`;
  return key.startsWith(head) && key.length > head.length ? key.slice(head.length) : null;
}

/** そのプロジェクトの、もうないワークツリーの書きかけのキーか（本体の分は残す。worktreePaths は本体を含むワークツリーのフォルダ） */
export function isStaleCommitKey(key: string, projectId: number, worktreePaths: ReadonlySet<string>): boolean {
  const worktree = worktreeOf(key, projectId);
  return worktree !== null && !worktreePaths.has(worktree);
}

/** そのプロジェクトの、ワークツリー（本体でない）の書きかけがあるか（なければワークツリーの一覧を聞きに行かない） */
export const hasWorktreeKeys = (keys: readonly string[], projectId: number): boolean => keys.some((key) => worktreeOf(key, projectId) !== null);
