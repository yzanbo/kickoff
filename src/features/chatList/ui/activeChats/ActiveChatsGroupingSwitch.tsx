import { ACTIVE_CHATS_GROUPING_LABELS, ACTIVE_CHATS_GROUPINGS, type ActiveChatsGrouping } from "@shared/chatList/activeChats";
import { Segmented } from "@/foundation/ui/kit/Segmented";
import { effectiveGrouping } from "./activeChatsView";

/**
 * 状態ごとの一覧の上の行の、まとめ方の切り替え（まとめない / プロジェクト別 / タスク別。設定の欄と同じ 1 つの値）。
 * 1 つのプロジェクトだけを出しているとき（projectEnabled が false）は「プロジェクト別」を押せず、実際に並べている形（まとめない）を選んだ見た目にする。
 * 押した項目が実際に並べている形と同じなら値を書き換えない（Segmented は選んでいる項目を押しても onChange を呼ぶ。
 * 「まとめない」を押しただけで、覚えた「プロジェクト別」が消えないように）
 */
export function ActiveChatsGroupingSwitch({ grouping, onChange, projectEnabled }: { grouping: ActiveChatsGrouping; onChange: (next: ActiveChatsGrouping) => void; projectEnabled: boolean }) {
  const shown = effectiveGrouping(grouping, !projectEnabled);
  return (
    <Segmented
      className="active-chats-grouping"
      size="sm"
      label="まとめ方"
      value={shown}
      onChange={(next) => {
        if (next !== shown) onChange(next);
      }}
      options={ACTIVE_CHATS_GROUPINGS.map((g) => ({
        value: g,
        label: ACTIVE_CHATS_GROUPING_LABELS[g],
        disabled: g === "project" && !projectEnabled,
        tip: g === "project" && !projectEnabled ? "プロジェクト別（すべてのプロジェクトのときだけ）" : undefined,
      }))}
    />
  );
}
