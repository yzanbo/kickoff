// ⌘K の「ゴミ箱」の節: このウィンドウのプロジェクト（本体はツールバーのプロジェクト）のゴミ箱の中身（消したファイル・チャットなど。共通のゴミ箱も）と、最近開いたもの（⌘K で開いた行。
// もう戻した・消えたものは出さない）。登録は ./paletteSources.ts（trash は projects より下なので、ゴミ箱の画面を出す projects が持つ）。
// ↵ はツールバーのアイコンと同じ所の「ゴミ箱」で、その行までスクロールして光らせ（戻すのは利用者）、⌘↵ は「ゴミ箱」の画面だけの別ウィンドウで同じに開く
import { File } from "lucide-react";
import type { Project } from "@shared/projects/types";
import type { TrashItem } from "@shared/trash/types";
import { formatDayTime } from "@/foundation/ui/lib/time";
import { Tag } from "@/foundation/ui/kit/Tag";
import { useRecentOf, type PaletteItem, type PaletteSection } from "@/features/palette/ui";
import { trashKindView, useProjectTrashes } from "@/features/trash/ui";
import { ProjectMark } from "./ProjectMark";
import { useProjects } from "./stores/projects";
import { openViewFromPalette, useWindowProject, viewWindowOpener } from "./toolPanel/toolBarViews";
import type { ToolViewOpenRequest } from "./toolPanel/toolViewRequest";
import { trashFolderOf, trashIdOf, trashItemRecentRef } from "./trashPaletteModel";
import { trashView } from "./trashView";

const EMPTY: PaletteSection = { items: [] };
const NO_IDS: readonly number[] = [];

/** ゴミ箱の 1 行（名前は一覧の名前。右に元の場所のフォルダと消した時刻。種類の印（AI に見せないノートなど）はチップ） */
function trashRow(project: Project, item: TrashItem, recent: boolean): PaletteItem {
  const view = trashKindView(item.kind);
  const Icon = view?.icon(item) ?? File;
  const request: ToolViewOpenRequest = { kind: "trashItem", id: item.id };
  const folder = trashFolderOf(item, project.repo_path);
  return {
    key: `trash:${project.id}:${item.id}`,
    label: item.label,
    text: item.label,
    hint: [folder, formatDayTime(item.trashed_at)].filter(Boolean).join(" · "),
    ...(item.origin ? { extras: [item.origin] } : {}),
    icon: <Icon size={15} aria-hidden />,
    ...(view?.badge ? { chips: <Tag>{view.badge}</Tag> } : {}),
    recent: trashItemRecentRef(project.id, item.id),
    run: () => openViewFromPalette(project.id, trashView.id, request),
    openInWindow: viewWindowOpener(project, trashView.id, { request }),
    ...(recent ? { recentOnly: true, hintMark: <ProjectMark project={project} /> } : {}),
  };
}

/** ⌘K の「ゴミ箱」の節（enabled の間だけ、このウィンドウのプロジェクトと、最近開いたゴミ箱の行のプロジェクトのゴミ箱を読む） */
export function useTrashSection(enabled: boolean): PaletteSection {
  const { projectsById } = useProjects();
  const windowProjectId = useWindowProject();
  const windowProject = windowProjectId === undefined ? undefined : projectsById.get(windowProjectId);
  const recents = useRecentOf("trashItem");
  const ids = enabled ? [...new Set([...(windowProject ? [windowProject.id] : []), ...recents.flatMap((e) => (e.projectId !== null && projectsById.has(e.projectId) ? [e.projectId] : []))])] : NO_IDS;
  const trashOf = useProjectTrashes(ids, enabled);
  if (!enabled) return EMPTY;
  const here = windowProject ? trashOf(windowProject.id) : null;
  const items = windowProject && here?.data ? here.data.map((item) => trashRow(windowProject, item, false)) : [];
  const recentRows = recents.flatMap((e) => {
    const project = e.projectId === null ? undefined : projectsById.get(e.projectId);
    const id = trashIdOf(e);
    const item = project ? trashOf(project.id).data?.find((i) => i.id === id) : undefined;
    return project && item ? [trashRow(project, item, true)] : [];
  });
  return { items: [...items, ...recentRows], loading: Boolean(windowProject) && !here?.loaded };
}
