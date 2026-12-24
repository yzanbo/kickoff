import "./TaskListTabs.css";
import { BellDot, FolderInput, MessageSquareDot, Plus, type LucideIcon } from "lucide-react";
import { IconButton } from "@/foundation/ui/kit/IconButton";
import type { Tabs } from "@/foundation/ui/kit/tabs/useTabs";
import { candidateCount, taskCount } from "@/features/tasks/ui/boardModel";
import { LIST_TAB_LABELS, LIST_TABS, type ListTab } from "@/features/tasks/ui/storedListTab";
import type { TaskScreenView } from "@/features/tasks/ui/useTaskScreen";
import type { ListTabMark, ListTabMarkKind } from "./taskTabsModel";

const MARK_ICONS: Record<ListTabMarkKind, LucideIcon> = { chat: MessageSquareDot, pending: FolderInput, proposals: BellDot };

/** タブの印（乗せると、何があるか） */
function TabMark({ mark }: { mark: ListTabMark }) {
  const Icon = MARK_ICONS[mark.kind];
  return (
    <span className="tasks-tab-mark" data-kind={mark.kind} data-tip={mark.text}>
      <Icon size={13} aria-label={mark.text} />
    </span>
  );
}

/** 見出しの行の右端の「＋」（heading のフォルダに入れる。null はタスク候補の直下） */
export function AddCandidateButton({ s, heading }: { s: Pick<TaskScreenView, "edit">; heading: string | null }) {
  const label = heading === null ? "タスク候補を入れる" : `「${heading}」にタスク候補を入れる`;
  return <IconButton icon={Plus} size="sm" iconSize={13} label={label} title={`${label}（思いついたことを、まずここに書いておけます）`} onClick={() => void s.edit.create("candidate", heading)} />;
}

/**
 * 「タスク」「タスク候補」のタブと、どちらのタブでも押せる「＋」（候補のタブの右クリックは、候補を入れる・フォルダを作る）。一覧・1 件の画面・検索の間のどれでも出す。
 * 件数は、検索の間は見つかった数（探している間は出さない）
 */
export function TaskListTabs({ s, tabs }: { s: TaskScreenView; tabs: Tabs<ListTab> }) {
  const counts: Record<ListTab, number> | null = s.view && { tasks: taskCount(s.view), candidates: candidateCount(s.view) };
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
