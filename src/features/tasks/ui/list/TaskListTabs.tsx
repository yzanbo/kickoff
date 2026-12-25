import "./TaskListTabs.css";
import { BellDot, FilePlus, FolderInput, FolderPlus, MessageSquareDot, type LucideIcon } from "lucide-react";
import { IconButton } from "@/foundation/ui/kit/IconButton";
import type { Tabs } from "@/foundation/ui/kit/tabs/useTabs";
import { candidateCount, taskCount } from "@/features/tasks/ui/boardModel";
import { LIST_TAB_LABELS, LIST_TABS, type ListTab } from "@/features/tasks/ui/storedListTab";
import type { TaskScreenView } from "@/features/tasks/ui/useTaskScreen";
import { CANDIDATE_ITEM_LABELS } from "./candidateLabels";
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

/** 「新しいタスク候補」のボタン（heading のフォルダの中に作る。null はタスク候補の直下）。フォルダの行では、どのフォルダかを名前に添える */
export function AddCandidateButton({ s, heading }: { s: Pick<TaskScreenView, "edit">; heading: string | null }) {
  const label = heading === null ? CANDIDATE_ITEM_LABELS.newCandidate : `${CANDIDATE_ITEM_LABELS.newCandidate}（${heading}）`;
  const title = heading === null ? `${label}（思いついたことを、まずここに書いておけます）` : label;
  return <IconButton icon={FilePlus} size="sm" iconSize={heading === null ? 14 : 13} label={label} title={title} onClick={() => void s.edit.create("candidate", heading)} />;
}

/**
 * 「タスク」「タスク候補」のタブと、右上のボタン（ノートの見出しと同じ並び。候補を作るほうはどの画面でも、フォルダを作るほうは候補の一覧を見ている間だけ出す。候補のタブの右クリックでも作れる）。タブは一覧・1 件の画面・検索の間のどれでも出す。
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
      {s.screen === "candidates" && <IconButton icon={FolderPlus} size="sm" iconSize={14} label={CANDIDATE_ITEM_LABELS.newFolder} onClick={() => void s.edit.create("folder", null)} />}
    </div>
  );
}
