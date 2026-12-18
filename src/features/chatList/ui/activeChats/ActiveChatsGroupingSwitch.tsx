import { ACTIVE_CHATS_GROUPING_LABELS, ACTIVE_CHATS_GROUPINGS, type ActiveChatsGrouping } from "@shared/chatList/activeChats";
import { Segmented } from "@/foundation/ui/kit/Segmented";
import { effectiveGrouping, groupingAfterPress } from "./activeChatsView";

/**
 * 状態ごとの一覧の上の行の、まとめ方の切り替え（まとめない / プロジェクト別 / タスク別。設定の欄と同じ 1 つの値）。
 * 1 つのプロジェクトだけを出しているとき（activeChatsView の multiProject が偽）は「プロジェクト別」を押せず、実際に並べている形（まとめない）を選んだ見た目にする。
 * 押したときに覚える値は groupingAfterPress（覚えた「プロジェクト別」を消さない）
 */
export function ActiveChatsGroupingSwitch({ grouping, onChange, multiProject }: { grouping: ActiveChatsGrouping; onChange: (next: ActiveChatsGrouping) => void; multiProject: boolean }) {
  return (
    <Segmented
      className="active-chats-grouping"
      size="sm"
      label="まとめ方"
      value={effectiveGrouping(grouping, !multiProject)}
      onChange={(pressed) => {
        const next = groupingAfterPress(grouping, pressed, multiProject);
        if (next) onChange(next);
      }}
      options={ACTIVE_CHATS_GROUPINGS.map((g) => ({
        value: g,
        label: ACTIVE_CHATS_GROUPING_LABELS[g],
        disabled: g === "project" && !multiProject,
        tip: g === "project" && !multiProject ? "プロジェクト別（いくつかのプロジェクトを出しているときだけ）" : undefined,
      }))}
    />
  );
}
