// ⌘K の「ファイル」の節の計算（純粋）: 最近開いたものでファイル・変更のファイルを指す形・パスの名前とフォルダ・最近開いたファイルのうち行を作るもの・
// AI のツールが開いたファイル・差分の形
import type { OpenViewRequest } from "@shared/chat/openView";
import type { RecentEntry, RecentRef } from "@/features/palette/ui";

/** 最近開いたものでファイルを指す形（id は作業場所の中のパス。作業場所は本体なら null） */
export const fileRecentRef = (projectId: number, path: string, worktree: string | null): RecentRef => ({ kind: "file", id: path, projectId, worktree });

/** 最近開いたもので「変更」の画面のファイル（AI の open_diff で開いた差分）を指す形（id はファイルと同じくパス） */
export const diffRecentRef = (projectId: number, path: string, worktree: string | null): RecentRef => ({ kind: "diff", id: path, projectId, worktree });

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
 * 最近開いたファイル（とそのプロジェクトの組）のうち行を作るもの（まだ開けるものは projects の useToolViewRecents で絞ってある）。いま探している作業場所のものは、
 * 一覧にないもの（消したファイル）を除く（ほかの作業場所の一覧は読まないので確かめない）
 */
export function recentFilesToShow<T extends { entry: RecentEntry }>(recents: readonly T[], current: { projectId: number; worktree: string | null; files: ReadonlySet<string> } | null): T[] {
  return recents.filter(({ entry: e }) => !current || e.projectId !== current.projectId || (e.worktree ?? null) !== current.worktree || current.files.has(e.id));
}

/**
 * 何も打たないときに作る、探す行のパス: いま探している作業場所の一覧（files。並びもそのまま）のうち、最近開いたファイル（opened。覚えている全部）にあるもの。
 * 何も打たないとき ⌘K が探す行から引くのは最近開いたものの行だけなので、一覧の全部（2 万行）は打ったときだけ作る
 */
export function openedPathsIn(opened: readonly RecentEntry[], place: { projectId: number; worktree: string | null }, files: readonly string[]): string[] {
  const here = new Set(opened.flatMap((e) => (e.projectId === place.projectId && (e.worktree ?? null) === place.worktree ? [e.id] : [])));
  return here.size === 0 ? [] : files.filter((path) => here.has(path));
}
