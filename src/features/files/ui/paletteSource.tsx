// ⌘K の「ファイル」の節: ツールバーのプロジェクトの、ツールパネルが見ている作業場所のファイル（名前とパスで探す。登録は ./paletteSources.ts）と、
// 最近開いたファイル（⌘K・AI のツールで開いたもの。開いた作業場所で開き直す）。
// ↵ はツールバーのアイコンと同じ所のツールパネルの「ファイル」で開き（ファイルのある作業場所に切り替える）、⌘↵ は「ファイル」の画面だけの別ウィンドウで開く
import type { Project } from "@shared/projects/types";
import { FileIcon } from "@/foundation/ui/code/FileIcon";
import type { PaletteItem, PaletteSection } from "@/features/palette/ui";
import { openViewFromPalette, PlaceChip, ProjectMark, useProjects, useToolPanelPlace, useToolViewRecents, viewWindowOpener } from "@/features/projects/ui";
import { filePathOf, fileRecentRef, recentFilesToShow, splitPath } from "./filePaletteModel";
import { useWorkplaceFiles } from "./filesStore";
import { filesView } from "./projectViews";

/** 探す所がないときに hook が読む作業場所（どの店の値も指さない） */
const NO_PLACE = { projectId: -1, worktree: null };
const EMPTY: PaletteSection = { items: [] };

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
    ...(recent ? { recentOnly: true, hintMark: <ProjectMark project={project} />, ...(worktree ? { chips: <PlaceChip projectId={project.id} worktree={worktree} /> } : {}) } : {}),
  };
}

/** ⌘K の「ファイル」の節（enabled の間だけ、ツールパネルの作業場所のファイルの一覧を読む。開くたびに取り直し、届くまでは前の一覧で探す） */
export function useFileSection(enabled: boolean): PaletteSection {
  const place = useToolPanelPlace();
  const active = enabled && place !== null;
  const files = useWorkplaceFiles(place ? { projectId: place.project.id, worktree: place.worktree } : NO_PLACE, { active, version: 0 });
  const recents = useToolViewRecents("file", enabled);
  const { projectsById } = useProjects();
  if (!enabled) return EMPTY;
  const list = active ? files.data : undefined;
  const items = place && list ? list.files.map((path) => fileRow(place.project, path, place.worktree, false)) : [];
  const current = place && list ? { projectId: place.project.id, worktree: place.worktree, files: new Set(list.files) } : null;
  const recentRows = recentFilesToShow(recents, current).flatMap((e) => {
    const project = e.projectId === null ? undefined : projectsById.get(e.projectId);
    return project ? [fileRow(project, filePathOf(e), e.worktree ?? null, true)] : [];
  });
  return {
    items: [...items, ...recentRows],
    chip: place && <PlaceChip projectId={place.project.id} worktree={place.worktree} />,
    loading: active && !list && files.loading,
    ...(list?.truncated ? { note: "ファイルが多いので途中まで" } : {}),
  };
}
