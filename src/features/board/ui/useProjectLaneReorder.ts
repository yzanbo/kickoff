import { useSetting } from "@/foundation/ui/hooks/useSetting";
import { ensureAllRows } from "@/foundation/ui/hooks/useProgressiveRows";
import { useReorder } from "@/foundation/ui/kit/drag/useReorder";
import { moveInList } from "@/foundation/ui/lib/moveInList";
import { PROJECT_DRAG_TYPE, projectsSettings, projectsApi, reorderableIds, useVisibleProjects } from "@/features/projects/ui";
import type { ChatBucket } from "@/features/chatList/ui";
import type { PlacedDraft } from "@/features/chatPanel/ui";

type Lane = ChatBucket<PlacedDraft>;

/**
 * 全プロジェクトのボードの、プロジェクトのレーンの見出しのドラッグでの並べ替え（レーンの並びはサイドバーと同じ並びなので、並べ替えもサイドバーと同じ）。
 * 共通のレーン（いつも先頭）はつかめず、落とす先にもならない。並び順が「最近動いた順」でも並べ替えられ、落とすと、いま見えている並びのまま動かした順を手動の並びとして保存し、手動の並びに切り替える。
 * enabled でなければ（プロジェクトのレーンでない・プロジェクトのボード）何も付けない。laneProps はレーン（ドロップ先・入る位置の線）、headProps は見出し（つかむところ）に付ける
 */
export function useProjectLaneReorder(enabled: boolean) {
  const { active } = useVisibleProjects();
  const [order, setOrder] = useSetting(projectsSettings.listOrder);
  const ids = reorderableIds(active);
  const reorder = useReorder({
    keys: ids,
    can: (id) => ids.includes(id),
    type: PROJECT_DRAG_TYPE,
    axis: "y",
    sideBy: "order",
    onStart: ensureAllRows,
    onMove: (from, to, side) => {
      void projectsApi.reorderProjects({ ids: moveInList(ids, from, to, side) ?? ids });
      if (order !== "manual") setOrder("manual");
    },
  });
  if (!enabled) return {};
  const idOf = (lane: Lane) => (lane.kind === "project" ? lane.projectId : undefined);
  return {
    laneProps: (lane: Lane) => {
      const id = idOf(lane);
      return id === undefined ? {} : { ...reorder.dropProps(id), ...reorder.attrsFor(id) };
    },
    headProps: (lane: Lane) => {
      const id = idOf(lane);
      const handle = id === undefined ? undefined : reorder.handle(id);
      return handle ? { draggable: true, title: "ドラッグでプロジェクトを並べ替える（サイドバーの並びも変わる）", ...handle } : {};
    },
  };
}
