import type { Project } from "@shared/projects/types";
import { useSetting } from "@/foundation/ui/hooks/useSetting";
import { useReorder } from "@/foundation/ui/kit/drag/useReorder";
import { ensureAllRows } from "@/foundation/ui/hooks/useProgressiveRows";
import { moveInList } from "@/foundation/ui/lib/moveInList";
import { projectsApi, reorderableIds } from "@/features/projects/ui";
import { PROJECT_DRAG_TYPE } from "@/features/chatList/ui";
import { samePinGroup } from "./projectListModel";
import { VIEW_SETTINGS } from "./viewSettings";

/**
 * プロジェクトのドラッグでの並べ替え（縦並びのカード・横スライドとアイコンの列の丸で共通。しまったもの・いつも先頭の共通は除く）。
 * タグで絞り込んでいても、隠れたものを含む並び全体（sorted）の中で動かす（隠れたものの位置を崩さない）。
 * 最近動いた順でも並べ替えられ、落とすと手動の並びに切り替える（見えている並びのまま、動かしたものだけが動く）
 */
export function useProjectReorder(sorted: readonly Project[]) {
  const [projectOrder, setProjectOrder] = useSetting(VIEW_SETTINGS.projectOrder);
  const projectIds = reorderableIds(sorted);
  return useReorder({
    keys: projectIds,
    type: PROJECT_DRAG_TYPE,
    axis: "y",
    sideBy: "order",
    can: (id) => projectIds.includes(id),
    // 固定したものはいつも先に並ぶので、固定したものとしていないものの境をまたぐ所には線を出さない（落とした所に収まる所だけ）
    canDrop: (from, to) => samePinGroup(sorted, from, to),
    onStart: ensureAllRows,
    onMove: (from, to, side) => {
      void projectsApi.reorderProjects(moveInList(projectIds, from, to, side) ?? projectIds);
      if (projectOrder !== "manual") setProjectOrder("manual");
    },
  });
}

/** プロジェクトのドラッグでの並べ替え（しまったものはつかめず、落とす先にもならない） */
export type ProjectReorder = ReturnType<typeof useProjectReorder>;
