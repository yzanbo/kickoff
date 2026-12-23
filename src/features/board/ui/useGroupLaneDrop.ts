import { reportFailure } from "@/foundation/ui/kit/ask";
import { useGroupDropTargets } from "./useGroupDropTargets";
import type { ChatBucket } from "@/features/chatList/ui";
import type { PlacedDraft } from "@/features/chatPanel/ui";
import { useGroups } from "@/features/groups/ui";

type Lane = ChatBucket<PlacedDraft>;

/**
 * プロジェクトのボードのレーン: グループ（列は状態）で、カードを別のグループのレーンへドラッグして落とすと、そのグループへ移す（「No Chat Group」のレーンならグループから外す）。
 * ドロップの決まりはグループの列と同じ useGroupDropTargets（ほかのプロジェクトのチャットは受けない）。
 * enabled でなければ何も付けない。laneProps は BoardLanes のレーンの要素に付ける（重ねている間は .drop-target）
 */
export function useGroupLaneDrop(projectId: number | undefined, enabled: boolean): { laneProps?: (lane: Lane) => Record<string, unknown> } {
  const groups = useGroups(enabled ? projectId : undefined);
  const { dropProps, dropClass } = useGroupDropTargets(projectId ?? 0, "lanes", {
    groups,
    run: (task, failed) => void task().catch(reportFailure(failed)),
  });
  if (!enabled || projectId === undefined) return {};
  /** レーンのグループ（グループのレーンはそのグループ、「No Chat Group」のレーンは null。ほかのレーンは落とし先にしない） */
  const groupOf = (lane: Lane): number | null | undefined => (lane.kind === "group" ? lane.group?.id : lane.kind === "ungrouped" ? null : undefined);
  return {
    laneProps: (lane) => {
      const groupId = groupOf(lane);
      if (groupId === undefined) return {};
      return { ...dropProps(groupId), className: dropClass(groupId) };
    },
  };
}
