import "./TaskListTabs.css";
import { BellDot, FolderInput, MessageSquareDot, Plus, type LucideIcon } from "lucide-react";
import { IconButton } from "@/foundation/ui/kit/IconButton";
import type { Tabs } from "@/foundation/ui/kit/tabs/useTabs";
import { LIST_TAB_LABELS, LIST_TABS, type ListTab } from "@/features/tasks/ui/storedListTab";
import type { ListTabMark, ListTabMarkKind } from "./taskTabsModel";
import type { TaskListState } from "./useTaskList";

const MARK_ICONS: Record<ListTabMarkKind, LucideIcon> = { chat: MessageSquareDot, pending: FolderInput, proposals: BellDot };

/** 見ていないタブの印（乗せると、何があるか） */
function TabMark({ mark }: { mark: ListTabMark }) {
  const Icon = MARK_ICONS[mark.kind];
  return (
    <span className="tasks-tab-mark" data-kind={mark.kind} data-tip={mark.text}>
      <Icon size={13} aria-label={mark.text} />
    </span>
  );
}

/** 見出しの行の右端の「＋」（heading のフォルダに入れる。null はタスク候補の直下） */
export function AddCandidateButton({ s, heading }: { s: TaskListState; heading: string | null }) {
  const label = heading === null ? "タスク候補を入れる" : `「${heading}」にタスク候補を入れる`;
  return <IconButton icon={Plus} size="sm" iconSize={13} label={label} title={`${label}（思いついたことを、まずここに書いておけます）`} onClick={() => void s.add(heading)} />;
}

/** 一覧の「タスク」「タスク候補」のタブと、どちらのタブでも押せる「＋」（候補のタブの右クリックは、候補を入れる・フォルダを作る）。検索の間は出さない */
export function TaskListTabs({ s, tabs, counts }: { s: TaskListState; tabs: Tabs<ListTab>; counts: Record<ListTab, number> | null }) {
  return (
    <div className="tasks-tabs-bar">
      <div className="tasks-tabs" {...tabs.listProps}>
        {LIST_TABS.map((tab) => (
          <button key={tab} type="button" className="tasks-tab" {...tabs.tabProps(tab)} onContextMenu={tab === "candidates" ? (e) => s.menu.open(e, { kind: "candidates" }) : undefined}>
            {LIST_TAB_LABELS[tab]}
            {counts && <span className="tasks-tab-count">{counts[tab]}</span>}
            {s.tabMarks[tab].map((mark) => (
              <TabMark key={mark.kind} mark={mark} />
            ))}
          </button>
        ))}
      </div>
      <AddCandidateButton s={s} heading={null} />
    </div>
  );
}
