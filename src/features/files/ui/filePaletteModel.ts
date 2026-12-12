// ⌘K の「ファイル」の節の計算（純粋）: 最近開いたものでファイル・変更のファイルを指す形・パスの名前とフォルダ・最近開いたファイルのうち行を作るもの・
// AI のツールが開いたファイル・差分の形
import type { OpenViewRequest } from "@shared/chat/openView";
import type { RecentEntry, RecentRef } from "@/features/palette/ui";

/** 最近開いたものでファイルを指す形（鍵は種類と id だけなので、id にプロジェクトを入れる。作業場所は本体なら null） */
export const fileRecentRef = (projectId: number, path: string, worktree: string | null): RecentRef => ({ kind: "file", id: `${projectId}:${path}`, projectId, worktree });

/** 最近開いたもので「変更」の画面のファイル（AI の open_diff で開いた差分）を指す形（id はファイルと同じ決め方） */
export const diffRecentRef = (projectId: number, path: string, worktree: string | null): RecentRef => ({ kind: "diff", id: `${projectId}:${path}`, projectId, worktree });

/** 最近開いたファイル・変更のファイルのパス（id のプロジェクトの後ろ） */
export const filePathOf = (ref: Pick<RecentRef, "id">): string => ref.id.slice(ref.id.indexOf(":") + 1);

/**
 * AI のツールが開いたファイル・差分を最近開いたものに載せる形（開いたチャットの作業場所で。ファイルを指さない差分は「変更」の画面そのもの = changesView）。
 * ほかの種類は null
 */
export function aiOpenedFileRecent(request: OpenViewRequest, changesView: (projectId: number) => RecentRef): RecentRef | null {
  if (request.kind === "file") return fileRecentRef(request.project_id, request.path, request.worktree);
  if (request.kind !== "diff") return null;
  return request.path === null ? changesView(request.project_id) : diffRecentRef(request.project_id, request.path, request.worktree);
}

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
