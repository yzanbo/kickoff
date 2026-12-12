// ⌘K の「ファイル」の節: ツールバーのプロジェクトの、ツールパネルが見ている作業場所のファイル（名前とパスで探す。登録は ./paletteSources.ts）と、
// 最近開いたファイル（⌘K・AI のツールで開いたもの。開いた作業場所で開き直す）・AI のツールが差分で開いたファイルの変更。
// ↵ はツールバーのアイコンと同じ所のツールパネルの「ファイル」（変更は「変更」）で開き（ファイルのある作業場所に切り替える）、⌘↵ はその画面だけの別ウィンドウで開く
import type { Project } from "@shared/projects/types";
import { FileDiff } from "lucide-react";
import { FileIcon } from "@/foundation/ui/code/FileIcon";
import type { PaletteItem, PaletteSection } from "@/features/palette/ui";
import { openViewFromPalette, PlaceChip, ProjectMark, useProjects, useToolPanelPlace, useToolViewRecents, viewWindowOpener } from "@/features/projects/ui";
import { diffRecentRef, filePathOf, fileRecentRef, recentFilesToShow, splitPath } from "./filePaletteModel";
import { useWorkplaceFiles } from "./filesStore";
import { filesView } from "./projectViews";

/** 探す所がないときに hook が読む作業場所（どの店の値も指さない） */
const NO_PLACE = { projectId: -1, worktree: null };
const EMPTY: PaletteSection = { items: [] };
/** 変更の画面（持ち主は git。中身はこの機能の EditorTab） */
const CHANGES_VIEW = "changes";

/** 最近開いたものの行に添えるもの（プロジェクトの印と、ワークツリーならそのチップ） */
const recentParts = (project: Project, worktree: string | null): Partial<PaletteItem> => ({
  recentOnly: true,
  hintMark: <ProjectMark project={project} />,
  ...(worktree ? { chips: <PlaceChip projectId={project.id} worktree={worktree} /> } : {}),
});

/** ファイルの 1 行（recent は最近開いたものにだけ出す行で、プロジェクトの印と、ワークツリーならそのチップを添える） */
function fileRow(project: Project, path: string, worktree: string | null, recent: boolean): PaletteItem {
  const { name, dir } = splitPath(path);
  const request = { kind: "file" as const, file: { path, ...(worktree ? { worktree } : {}) } };
  return {
    key: `file:${project.id}:${worktree ?? ""}:${path}`,
    label: name,
    text: name,
    aliases: [path],
    hint: dir,
    icon: <FileIcon name={name} />,
    recent: fileRecentRef(project.id, path, worktree),
    run: () => openViewFromPalette(project.id, filesView.id, request),
    openInWindow: viewWindowOpener(project, filesView.id, { request }),
    ...(recent ? recentParts(project, worktree) : {}),
  };
}

/** AI のツールが差分で開いたファイルの変更の 1 行（最近開いたものにだけ出す。選ぶと「変更」の画面でそのファイルの変更を選ぶ） */
function changeRow(project: Project, path: string, worktree: string | null): PaletteItem {
  const { name, dir } = splitPath(path);
  const request = { kind: "change" as const, path, ...(worktree ? { worktree } : {}) };
  return {
    key: `change:${project.id}:${worktree ?? ""}:${path}`,
    label: `${name} の変更`,
    text: name,
    aliases: [path],
    hint: dir,
    icon: <FileDiff size={15} aria-hidden />,
    recent: diffRecentRef(project.id, path, worktree),
    run: () => openViewFromPalette(project.id, CHANGES_VIEW, request),
    openInWindow: viewWindowOpener(project, CHANGES_VIEW, { request }),
    ...recentParts(project, worktree),
  };
}

/** ⌘K の「ファイル」の節（enabled の間だけ、ツールパネルの作業場所のファイルの一覧を読む。開くたびに取り直し、届くまでは前の一覧で探す） */
export function useFileSection(enabled: boolean): PaletteSection {
  const place = useToolPanelPlace();
  const active = enabled && place !== null;
  const files = useWorkplaceFiles(place ? { projectId: place.project.id, worktree: place.worktree } : NO_PLACE, { active, version: 0 });
  const recents = useToolViewRecents("file", enabled);
  const diffRecents = useToolViewRecents("diff", enabled);
  const { projectsById } = useProjects();
  if (!enabled) return EMPTY;
  const list = active ? files.data : undefined;
  const items = place && list ? list.files.map((path) => fileRow(place.project, path, place.worktree, false)) : [];
  const current = place && list ? { projectId: place.project.id, worktree: place.worktree, files: new Set(list.files) } : null;
  const recentRows = recentFilesToShow(recents, current).flatMap((e) => {
    const project = e.projectId === null ? undefined : projectsById.get(e.projectId);
    return project ? [fileRow(project, filePathOf(e), e.worktree ?? null, true)] : [];
  });
  // 変更はもうなくても出す（選ぶと「変更」の画面を開く。消したファイルの変更もある）
  const changeRows = diffRecents.flatMap((e) => {
    const project = e.projectId === null ? undefined : projectsById.get(e.projectId);
    return project ? [changeRow(project, filePathOf(e), e.worktree ?? null)] : [];
  });
  return {
    items: [...items, ...recentRows, ...changeRows],
    chip: place && <PlaceChip projectId={place.project.id} worktree={place.worktree} />,
    loading: active && !list && files.loading,
    ...(list?.truncated ? { note: "ファイルが多いので途中まで" } : {}),
  };
}
