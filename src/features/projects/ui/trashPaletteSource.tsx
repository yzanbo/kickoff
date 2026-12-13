// ⌘K の「ゴミ箱」の節: このウィンドウのプロジェクト（本体はツールバーのプロジェクト）のゴミ箱の中身（消したファイル・チャットなど。共通のゴミ箱も）と、最近開いたもの（⌘K で開いた行。
// もう戻した・消えたものは出さない）。登録は ./paletteSources.ts（trash は projects より下なので、ゴミ箱の画面を出す projects が持つ）。
// ↵ はツールバーのアイコンと同じ所の「ゴミ箱」で、その行までスクロールして光らせ（戻すのは利用者）、⌘↵ は「ゴミ箱」の画面だけの別ウィンドウで同じに開く
import { File } from "lucide-react";
import type { Project } from "@shared/projects/types";
import { trashFolderOf } from "@shared/trash/origin";
import type { TrashItem } from "@shared/trash/types";
import { formatDayTime } from "@/foundation/ui/lib/time";
import { Tag } from "@/foundation/ui/kit/Tag";
import { EMPTY_ROWS, type PaletteItem, type PaletteSection } from "@/features/palette/ui";
import { trashKindView, useProjectTrashes } from "@/features/trash/ui";
import { useWindowProject, viewRowOpeners } from "./toolPanel/toolBarViews";
import { trashItemRequest } from "./toolPanel/toolViewRequest";
import { recentRowParts, useProjectRecents } from "./toolPanel/toolViewSearch";
import { recentProjectIds } from "./toolPanel/toolViewSearchModel";
import { trashItemRecentRef } from "./trashPaletteModel";
import { trashView } from "./trashView";

const NO_IDS: readonly number[] = [];

/** ゴミ箱の 1 行（名前は一覧の名前。右に元の場所のフォルダと消した時刻。種類の印（AI に見せないノートなど）はチップ） */
function trashRow(project: Project, item: TrashItem, recent: boolean): PaletteItem {
  const view = trashKindView(item.kind);
  const Icon = view?.icon(item) ?? File;
  const folder = trashFolderOf(item.origin, project.repo_path);
  return {
    key: `trash:${project.id}:${item.id}`,
    label: item.label,
    text: item.label,
    hint: [folder, formatDayTime(item.trashed_at)].filter(Boolean).join(" · "),
    ...(item.origin ? { extras: [item.origin] } : {}),
    icon: <Icon size={15} aria-hidden />,
    ...(view?.badge ? { chips: <Tag>{view.badge}</Tag> } : {}),
    recent: trashItemRecentRef(project.id, item.id),
    ...viewRowOpeners(project, trashView.id, trashItemRequest(item.id)),
    ...(recent ? recentRowParts(project) : {}),
  };
}

/** ⌘K の「ゴミ箱」の節（enabled の間だけ、このウィンドウのプロジェクトと、最近開いたゴミ箱の行のプロジェクトのゴミ箱を読む） */
export function useTrashSection(enabled: boolean): PaletteSection {
  const windowProject = useWindowProject();
  const recents = useProjectRecents("trashItem");
  const trashOf = useProjectTrashes(enabled ? recentProjectIds(recents, windowProject) : NO_IDS, enabled);
  if (!enabled) return EMPTY_ROWS;
  const here = windowProject ? trashOf(windowProject.id) : null;
  const items = windowProject && here?.data ? here.data.map((item) => trashRow(windowProject, item, false)) : [];
  const recentRows = recents.flatMap(({ entry, project }) => {
    const item = trashOf(project.id).data?.find((i) => i.id === entry.id);
    return item ? [trashRow(project, item, true)] : [];
  });
  return { items, recentRows, loading: Boolean(windowProject) && !here?.loaded };
}
