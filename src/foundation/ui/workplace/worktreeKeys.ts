// 作業場所ごとの保存のキー（純粋）: 「プロジェクト:ワークツリーのフォルダ」（本体は空。workplaceKey と同じ形）か、その後ろに ":" ＋ パスを付けたもの
// （コミットのメッセージの書きかけ・保存していないコードの控え）

/** そのプロジェクトのワークツリー（本体でない）のキーなら、ワークツリーのフォルダから後ろ（ほかは null） */
function worktreePart(key: string, projectId: number): string | null {
  const head = `${projectId}:`;
  if (!key.startsWith(head)) return null;
  const rest = key.slice(head.length);
  return rest === "" || rest.startsWith(":") ? null : rest;
}

/** そのプロジェクトの、もうないワークツリーのキーか（本体の分は残す。worktreePaths は本体を含むワークツリーのフォルダ） */
export function isGoneWorktreeKey(key: string, projectId: number, worktreePaths: ReadonlySet<string>): boolean {
  const rest = worktreePart(key, projectId);
  return rest !== null && ![...worktreePaths].some((path) => rest === path || rest.startsWith(`${path}:`));
}

/** そのプロジェクトの、ワークツリー（本体でない）のキーがあるか（なければワークツリーの一覧を聞きに行かない） */
export const hasWorktreeKeys = (keys: readonly string[], projectId: number): boolean => keys.some((key) => worktreePart(key, projectId) !== null);
