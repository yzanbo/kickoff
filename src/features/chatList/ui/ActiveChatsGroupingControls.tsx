// 状態ごとの一覧のまとめ方の値と、設定の「表示」の欄（⌘⇧A の上の行の切り替え ActiveChatsGroupingSwitch と同じ 1 つの値）
import { ACTIVE_CHATS_GROUPING_LABELS, ACTIVE_CHATS_GROUPINGS, type ActiveChatsGrouping } from "@shared/chatList/activeChats";
import { ACTIVE_CHATS_GROUPING_ITEM_NAME } from "@shared/chatList/settingsNames";
import { useCommandKeys } from "@/foundation/ui/commands";
import { ChoiceField } from "@/foundation/ui/kit/ChoiceField";
import { useSetting } from "@/foundation/ui/hooks/useSetting";
import { storage } from "./storage";

export const useActiveChatsGrouping = () => useSetting(storage.settings.activeChatsGrouping);

/** 設定の「表示」のまとめ方の欄 */
export function ActiveChatsGroupingField() {
  const [grouping, setGrouping] = useActiveChatsGrouping();
  // ⌘⇧A の一覧は開くキー（chatList.activeChats）の表示で呼ぶ。キーがなければ一覧の名前で呼ぶ
  const activeKey = useCommandKeys("chatList.activeChats");
  const activeList = activeKey ? `${activeKey} の一覧` : "状態ごとの一覧";
  return (
    <ChoiceField<ActiveChatsGrouping>
      label={ACTIVE_CHATS_GROUPING_ITEM_NAME.label}
      help={`${activeList}と、見出しの右端のボタンで開くすべてのプロジェクトの一覧の並べ方です。一覧の上の切り替えでも替えられます。`}
      value={grouping}
      onChange={setGrouping}
      options={ACTIVE_CHATS_GROUPINGS.map((g) => ({ value: g, label: ACTIVE_CHATS_GROUPING_LABELS[g] }))}
    />
  );
}
