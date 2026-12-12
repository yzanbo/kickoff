// ⌘K の「ゴミ箱」の節の計算（純粋）: 最近開いたものでゴミ箱の行を指す形と読み戻し・行の右に出す元の場所
import type { TrashItem } from "@shared/trash/types";
import type { RecentRef } from "@/features/palette/ui";

/** 最近開いたものでゴミ箱の行を指す形（鍵は種類と id だけなので、id にプロジェクトを入れる） */
export const trashItemRecentRef = (projectId: number, trashId: string): RecentRef => ({ kind: "trashItem", id: `${projectId}:${trashId}`, projectId });

/** 最近開いたもので指したゴミ箱の ID（id のプロジェクトの後ろ） */
export const trashIdOf = (ref: Pick<RecentRef, "id">): string => ref.id.slice(ref.id.indexOf(":") + 1);

/**
 * 元の場所のフォルダ（プロジェクトのフォルダの中ならそこから。名前は行に出すので除く）。
 * プロジェクトのフォルダのいちばん上のもの・場所のないもの（チャット・プロジェクト）は null
 */
export function trashFolderOf(item: Pick<TrashItem, "origin">, repoPath: string): string | null {
  if (!item.origin) return null;
  const shown = item.origin.startsWith(`${repoPath}/`) ? item.origin.slice(repoPath.length + 1) : item.origin;
  const at = shown.lastIndexOf("/");
  return at > 0 ? shown.slice(0, at) : null;
}
