// ⌘K の「ファイル」の節の計算（純粋）: 最近開いたものでファイルを指す形・パスの名前とフォルダ・最近開いたファイルのうち行を作るもの
import type { RecentEntry, RecentRef } from "@/features/palette/ui";

/** 最近開いたものでファイルを指す形（鍵は種類と id だけなので、id にプロジェクトを入れる。作業場所は本体なら null） */
export const fileRecentRef = (projectId: number, path: string, worktree: string | null): RecentRef => ({ kind: "file", id: `${projectId}:${path}`, projectId, worktree });

/** 最近開いたファイルのパス（id のプロジェクトの後ろ） */
export const filePathOf = (ref: Pick<RecentRef, "id">): string => ref.id.slice(ref.id.indexOf(":") + 1);

/** パスの名前（最後の / の後ろ）とフォルダ（前。いちばん上のファイルは空） */
export function splitPath(path: string): { name: string; dir: string } {
  const at = path.lastIndexOf("/");
  return at < 0 ? { name: path, dir: "" } : { name: path.slice(at + 1), dir: path.slice(0, at) };
}

/**
 * 最近開いたファイルのうち行を作るもの（まだ開けるものは projects の openableRecents で絞ってある）。いま探している作業場所のものは、
 * 一覧にないもの（消したファイル）を除く（ほかの作業場所の一覧は読まないので確かめない）
 */
export function recentFilesToShow(entries: readonly RecentEntry[], current: { projectId: number; worktree: string | null; files: ReadonlySet<string> } | null): RecentEntry[] {
  return entries.filter((e) => !current || e.projectId !== current.projectId || (e.worktree ?? null) !== current.worktree || current.files.has(filePathOf(e)));
}
