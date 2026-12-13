// ⌘K の「ファイル」の節: ツールバーのプロジェクトの、ツールパネルが見ている作業場所のファイル（名前とパスで探す。登録は ./paletteSources.ts）と、
// 最近開いたファイル（⌘K・AI のツールで開いたもの。開いた作業場所で開き直す）・AI のツールが差分で開いたファイルの変更。
// ↵ はツールバーのアイコンと同じ所のツールパネルの「ファイル」（変更は「変更」）で開き（ファイルのある作業場所に切り替える）、⌘↵ はその画面だけの別ウィンドウで開く
import type { Project } from "@shared/projects/types";
import { FileDiff } from "lucide-react";
import { FileIcon } from "@/foundation/ui/code/FileIcon";
import { splitPath } from "@/foundation/ui/lib/format";
import { EMPTY_ROWS, useRecentOf, type PaletteItem, type PaletteSection } from "@/features/palette/ui";
import { fileRequest, NO_PROJECT_ID, PlaceChip, recentRowParts, useToolPanelPlace, useToolViewRecents, viewRowOpeners } from "@/features/projects/ui";
import { diffRecentRef, fileRecentRef, openedPathsIn, recentFilesToShow } from "./filePaletteModel";
import { useWorkplaceFiles } from "./filesStore";
import { filesView } from "./projectViews";

/** 探す所がないときに hook が読む作業場所（どの店の値も指さない） */
const NO_PLACE = { projectId: NO_PROJECT_ID, worktree: null };
const NO_PATHS: readonly string[] = [];
/** 変更の画面（持ち主は git。中身はこの機能の EditorTab） */
const CHANGES_VIEW = "changes";

/** ファイルの 1 行（recent は最近開いたものにだけ出す行で、プロジェクトの印と、ワークツリーならそのチップを添える） */
function fileRow(project: Project, path: string, worktree: string | null, recent: boolean): PaletteItem {
  const { name, dir } = splitPath(path);
  return {
    key: `file:${project.id}:${worktree ?? ""}:${path}`,
    label: name,
    text: name,
    aliases: [path],
    hint: dir,
    icon: <FileIcon name={name} />,
    recent: fileRecentRef(project.id, path, worktree),
    ...viewRowOpeners(project, filesView.id, fileRequest(path, worktree)),
    ...(recent ? recentRowParts(project, worktree) : {}),
  };
}

/** AI のツールが差分で開いたファイルの変更の 1 行（最近開いたものにだけ出す。選ぶと「変更」の画面でそのファイルの変更を選ぶ） */
function changeRow(project: Project, path: string, worktree: string | null): PaletteItem {
  const { name, dir } = splitPath(path);
  return {
    key: `change:${project.id}:${worktree ?? ""}:${path}`,
    label: `${name} の変更`,
    text: name,
    aliases: [path],
    hint: dir,
    icon: <FileDiff size={15} aria-hidden />,
    recent: diffRecentRef(project.id, path, worktree),
    ...viewRowOpeners(project, CHANGES_VIEW, { kind: "change", path, ...(worktree ? { worktree } : {}) }),
    ...recentRowParts(project, worktree),
  };
}

/**
 * ⌘K の「ファイル」の節（enabled の間だけ、ツールパネルの作業場所のファイルの一覧を読む。開くたびに取り直し、届くまでは前の一覧で探す）。
 * 一覧の全部の行は打ったときだけ作る（何も打たないときは、⌘K が最近開いたものの行を引く分だけ。openedPathsIn）
 */
export function useFileSection(enabled: boolean, query: string): PaletteSection {
  const place = useToolPanelPlace(enabled);
  const active = enabled && place !== null;
  const files = useWorkplaceFiles(place ? { projectId: place.project.id, worktree: place.worktree } : NO_PLACE, { active, version: 0 });
  const recents = useToolViewRecents("file", enabled);
  const diffRecents = useToolViewRecents("diff", enabled);
  const opened = useRecentOf("file", { all: true });
  // 打っているかだけで決める（打つたびに 2 万行を作り直さない）
  const searching = query.trim() !== "";
  if (!enabled) return EMPTY_ROWS;
  const list = active ? files.data : undefined;
  const paths = place && list ? (searching ? list.files : openedPathsIn(opened, { projectId: place.project.id, worktree: place.worktree }, list.files)) : NO_PATHS;
  const items = place ? paths.map((path) => fileRow(place.project, path, place.worktree, false)) : [];
  const current = place && list ? { projectId: place.project.id, worktree: place.worktree, files: new Set(list.files) } : null;
  const recentRows = recentFilesToShow(recents, current).map(({ entry, project }) => fileRow(project, entry.id, entry.worktree ?? null, true));
  // 変更はもうなくても出す（選ぶと「変更」の画面を開く。消したファイルの変更もある）
  const changeRows = diffRecents.map(({ entry, project }) => changeRow(project, entry.id, entry.worktree ?? null));
  return {
    items,
    recentRows: [...recentRows, ...changeRows],
    chip: place && <PlaceChip projectId={place.project.id} worktree={place.worktree} />,
    loading: active && !list && files.loading,
    ...(list?.truncated ? { note: "ファイルが多いので途中まで" } : {}),
  };
}
