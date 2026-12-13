// 状態ごとのチャットのまとめ方を替えるところ: 設定の「表示」の欄・すべてのプロジェクトのポップオーバーの切り替え・⌘⇧A の絞り込みの行の切り替え（3 か所とも同じ 1 つの値）
import { FolderTree } from "lucide-react";
import { STATE_CHATS_GROUPING_ITEM_NAME } from "@shared/chatList/settingsNames";
import { useCommandKeys } from "@/foundation/ui/commands";
import { cx } from "@/foundation/ui/lib/cx";
import { ChoiceField } from "@/foundation/ui/kit/ChoiceField";
import { IconButton } from "@/foundation/ui/kit/IconButton";
import { useSetting } from "@/foundation/ui/hooks/useSetting";
import { storage } from "./storage";
import { STATE_CHATS_GROUPING_LABELS, STATE_CHATS_GROUPINGS, type StateChatsGrouping } from "./stateChatsGrouping";

export const useStateChatsGrouping = () => useSetting(storage.settings.stateChatsGrouping);

/** 設定の「表示」のまとめ方の欄 */
export function StateChatsGroupingField() {
  const [grouping, setGrouping] = useStateChatsGrouping();
  // ⌘⇧A の一覧は開くキー（chatList.activeChats）の表示で呼ぶ。キーがなければ一覧の名前で呼ぶ
  const activeKey = useCommandKeys("chatList.activeChats");
  const activeList = activeKey ? `${activeKey} の一覧` : "作業中・回答待ち・未読・失敗の一覧";
  return (
    <ChoiceField<StateChatsGrouping>
      label={STATE_CHATS_GROUPING_ITEM_NAME.label}
      help={`プロジェクトの見出しの右端のボタンで開く「状態ごとのチャット」の「すべてのプロジェクト」と、${activeList}の並べ方です。「プロジェクトごと」は、プロジェクトの見出し（サイドバーと同じ並び）の下を、作業中・回答待ち・未読・失敗に分けます。一覧の中の切り替えでも替えられます。`}
      value={grouping}
      onChange={setGrouping}
      options={STATE_CHATS_GROUPINGS.map((g) => ({ value: g, label: STATE_CHATS_GROUPING_LABELS[g] }))}
    />
  );
}

/** 押すたびに状態ごと ⇄ プロジェクトごと（押しているとき = プロジェクトごと） */
const toggleLabel = (grouping: StateChatsGrouping) => (grouping === "project" ? "状態ごとにまとめる（いまはプロジェクトごと）" : "プロジェクトごとにまとめる（いまは状態ごと）");
const flip = (grouping: StateChatsGrouping): StateChatsGrouping => (grouping === "project" ? "state" : "project");

/**
 * すべてのプロジェクトのポップオーバー（AllStateChats）の上の切り替え。1 つのプロジェクトだけを出しているときは分けないので押せない
 * （出しておくのは、タブを替えても上の行の幅が動かないように）
 */
export function StateChatsGroupingButton({ disabled }: { disabled: boolean }) {
  const [grouping, setGrouping] = useStateChatsGrouping();
  return (
    <IconButton
      icon={FolderTree}
      size="sm"
      className="state-chats-grouping"
      label={disabled ? "プロジェクトごとにまとめる（すべてのプロジェクトのときだけ）" : toggleLabel(grouping)}
      active={grouping === "project"}
      aria-pressed={grouping === "project"}
      disabled={disabled}
      onClick={() => setGrouping(flip(grouping))}
    />
  );
}

/** ⌘⇧A の絞り込みの行の切り替え（アーカイブ済みの切り替えと同じチップの形。1 つのプロジェクトに絞っているときは押せない） */
export function StateChatsGroupingPill({ disabled }: { disabled: boolean }) {
  const [grouping, setGrouping] = useStateChatsGrouping();
  const on = grouping === "project";
  return (
    <button
      type="button"
      className={cx("palette-toggle pill", on && "active")}
      aria-pressed={on}
      disabled={disabled}
      title={disabled ? "プロジェクトごとにまとめる（「すべて」のときだけ）" : toggleLabel(grouping)}
      onClick={() => setGrouping(flip(grouping))}
    >
      <FolderTree size={12} aria-hidden />
      {STATE_CHATS_GROUPING_LABELS.project}
    </button>
  );
}
