import "./ScopeChatsPopover.css";
import type { RefObject } from "react";
import { ACTIVE_SCOPE_LABELS, type ActiveScope } from "@shared/chatList/activeChats";
import { Popover } from "@/foundation/ui/kit/Popover";
import { Segmented } from "@/foundation/ui/kit/Segmented";
import { menuKeys } from "@/foundation/ui/kit/keys";
import { useRovingList } from "@/foundation/ui/kit/list/useRovingList";
import { useChatStates } from "@/features/chat/ui";
import { useActiveChatsGrouping } from "@/features/chatList/ui/ActiveChatsGroupingControls";
import type { ScopeSource } from "./allProjectChats";
import { activeChatsView, effectiveGrouping, onlyUnread } from "./activeChatsView";
import { ActiveChatsGroupingSwitch } from "./ActiveChatsGroupingSwitch";
import { ActiveChatsList } from "./ActiveChatsList";
import { scopeEmptyText, tabStates, type ScopeChatsOpen } from "./scopeChatsModel";
import { StateTabs } from "./StateTabs";
import { useActiveChatsList } from "./useActiveChatsList";

/** ↑↓ でたどる所: 行の「チャットを開く」ボタンだけ（タスクのチップ・タブ・切り替えは入れない） */
const rowButtons = (root: HTMLElement) => [...root.querySelectorAll<HTMLElement>(".active-chat-open")];

/**
 * 見出しの組の下に開く状態ごとの一覧（置き方の 2 つ目。部品は ⌘⇧A と同じ ActiveChatsList）。
 * 上から、範囲の切り替え（このプロジェクト / すべて。範囲が 1 つなら出さない）とまとめ方の切り替え・状態のタブ・まとまりと既読にするボタン。
 * 位置の基準は開いた組のまま（範囲を替えても動かない）。組の中に描くと、幅で名前を隠す @container project-stats の規則が中のバッジやタブにも当たるので、
 * body の直下に出す（portal）。開いている間に状態が変わったら、そのまま並び直す（閉じない）
 */
export function ScopeChatsPopover({
  anchor,
  opened,
  scopes,
  sources,
  onChange,
  onClose,
}: {
  /** 開いた組 */
  anchor: RefObject<HTMLElement | null>;
  opened: ScopeChatsOpen;
  /** 見出しに並ぶ範囲（範囲の切り替えの選択肢） */
  scopes: readonly ActiveScope[];
  sources: Record<ActiveScope, ScopeSource | null>;
  onChange: (next: ScopeChatsOpen) => void;
  onClose: () => void;
}) {
  const { pending } = useChatStates();
  const [grouping, setGrouping] = useActiveChatsGrouping();
  const source = sources[opened.scope];
  const projectEnabled = opened.scope === "all";
  const states = tabStates(opened.tab);
  const view = activeChatsView({
    chats: source?.chats ?? [],
    projects: source?.projects ?? [],
    states,
    grouping: effectiveGrouping(grouping, !projectEnabled),
    pending,
  });
  const list = useActiveChatsList({ sections: view.sections, unreadOnly: onlyUnread(states), close: onClose });
  const nav = useRovingList({ mode: "focus", moveKeys: menuKeys, items: rowButtons });
  const label = "状態ごとのチャット";
  return (
    <Popover anchor={anchor} gap={6} label={label} portal className="scope-chats-popover" onClose={onClose} onKeyDown={nav.onKeyDown}>
      <div className="scope-chats-bar">
        {scopes.length > 1 && (
          <Segmented
            className="scope-chats-scope"
            size="sm"
            label="範囲"
            value={opened.scope}
            onChange={(scope) => scope !== opened.scope && onChange({ ...opened, scope })}
            options={scopes.map((s) => ({ value: s, label: ACTIVE_SCOPE_LABELS[s] }))}
          />
        )}
        <ActiveChatsGroupingSwitch grouping={grouping} onChange={setGrouping} projectEnabled={projectEnabled} />
      </div>
      <StateTabs counts={view.counts} tab={opened.tab} onChange={(tab) => onChange({ ...opened, tab })} />
      <ActiveChatsList
        list={list}
        sections={view.sections}
        look={{ showProject: projectEnabled && (source?.projects.length ?? 0) > 1 }}
        frame={({ body, footer }) => (
          <div className="active-chats-list" data-place="popover">
            {list.chats.length === 0 ? <p className="scope-chats-empty muted">{scopeEmptyText(opened.scope, opened.tab)}</p> : body}
            {footer}
          </div>
        )}
      />
    </Popover>
  );
}
