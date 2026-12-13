// ゴミ箱の行の元の場所の見せ方（純粋）。ゴミ箱の画面の行・⌘K の「ゴミ箱」の行・AI の探すツールが同じ決まりで出す
// （パスの区切りは「/」だけを見る。この Mac のパスなので）

/** 元の場所の見せ方（プロジェクトのフォルダ repoPath の中なら、そこからの場所。場所のないもの（チャット・プロジェクト）は null） */
export function trashOriginText(origin: string | null, repoPath: string | null | undefined): string | null {
  if (!origin) return null;
  return repoPath && origin.startsWith(`${repoPath}/`) ? origin.slice(repoPath.length + 1) : origin;
}

/** 元の場所のフォルダ（trashOriginText から名前を除いたもの。プロジェクトのフォルダのいちばん上のもの・場所のないものは null） */
export function trashFolderOf(origin: string | null, repoPath: string | null | undefined): string | null {
  const shown = trashOriginText(origin, repoPath);
  const at = shown === null ? -1 : shown.lastIndexOf("/");
  return shown !== null && at > 0 ? shown.slice(0, at) : null;
}
