// コミットのメッセージの書きかけのキー（純粋）: 「プロジェクト:ワークツリーのフォルダ」（本体は空。土台の workplaceKey と同じ形）

/** そのプロジェクトの、もうないワークツリーの書きかけのキー（本体の分は残す。worktreePaths は本体を含むワークツリーのフォルダ） */
export function staleCommitKeys(keys: readonly string[], projectId: number, worktreePaths: ReadonlySet<string>): string[] {
  const head = `${projectId}:`;
  return keys.filter((key) => key.startsWith(head) && key.length > head.length && !worktreePaths.has(key.slice(head.length)));
}

/** そのプロジェクトの、ワークツリー（本体でない）の書きかけがあるか（なければワークツリーの一覧を聞きに行かない） */
export const hasWorktreeKeys = (keys: readonly string[], projectId: number): boolean => keys.some((key) => key.startsWith(`${projectId}:`) && key.length > `${projectId}:`.length);
