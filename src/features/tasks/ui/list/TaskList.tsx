import "./TaskList.css";
import { useRef, type MouseEvent, type ReactNode } from "react";
import { ClipboardList, Lightbulb, SearchX, type LucideIcon } from "lucide-react";
import { EmptyState } from "@/foundation/ui/kit/EmptyState";
import { ErrorText } from "@/foundation/ui/kit/ErrorText";
import { SearchField } from "@/foundation/ui/kit/SearchField";
import { useTabs } from "@/foundation/ui/kit/tabs/useTabs";
import { candidateCount, hasCandidate, isEmptyView, taskCount, type BoardView } from "@/features/tasks/ui/boardModel";
import { LIST_TAB_LABELS, LIST_TABS, type ListTab } from "@/features/tasks/ui/storedListTab";
import type { TaskNav } from "@/features/tasks/ui/taskNav";
import { TaskListMenu } from "./TaskListMenu";
import { CandidateList, PhaseList } from "./TaskListSections";
import { AddCandidateButton, TaskListTabs } from "./TaskListTabs";
import { PendingSection } from "./TaskPendingSection";
import { useHighlightScroll } from "./useHighlightScroll";
import { useTaskList, type TaskListPlace, type TaskListState } from "./useTaskList";

const TAB_ICONS: Record<ListTab, LucideIcon> = { tasks: ClipboardList, candidates: Lightbulb };

/** 「タスク」のタブ（取り込み待ち → 大グループ。なければ、候補から始める案内） */
function TasksTab({ s, view }: { s: TaskListState; view: BoardView }) {
  if (view.pending.length === 0 && view.phases.length === 0) {
    return (
      <EmptyState
        icon={ClipboardList}
        title="タスクはまだありません"
        actions={
          <button type="button" className="btn" data-size="sm" onClick={() => s.setTab("candidates")}>
            タスク候補を見る
          </button>
        }
      >
        右上の「＋」でタスク候補を書き、候補の右クリックの「タスク化する」で番号付きのフォルダができます。調べたことや資料をそこに置けます。
      </EmptyState>
    );
  }
  return (
    <>
      {view.pending.length > 0 && <PendingSection s={s} pending={view.pending} />}
      <PhaseList s={s} phases={view.phases} />
    </>
  );
}

/** 「タスク候補」のタブ（候補もフォルダもなければ、入れ方の案内） */
function CandidatesTab({ s, view }: { s: TaskListState; view: BoardView }) {
  if (view.candidates && hasCandidate(view.candidates)) return <CandidateList s={s} candidates={view.candidates} />;
  return (
    <EmptyState icon={Lightbulb} title="タスク候補はまだありません">
      右上の「＋」でタイトルを書くと、ノートのフォルダの「タスク/タスク候補/」に候補の .md ができます。フォルダは「タスク候補」のタブの右クリックで作れます。
    </EmptyState>
  );
}

/** 検索の間の見出し（タブの代わりに、当たりを「タスク」と「タスク候補」に分ける） */
function ResultHead({ tab, count, actions, onContextMenu }: { tab: ListTab; count: number; actions?: ReactNode; onContextMenu?: (e: MouseEvent) => void }) {
  const Icon = TAB_ICONS[tab];
  return (
    <div className="tasks-result-head" onContextMenu={onContextMenu}>
      <Icon size={13} aria-hidden />
      <span className="tasks-result-name">{LIST_TAB_LABELS[tab]}</span>
      {actions}
      <span className="tasks-result-count">{count}</span>
    </div>
  );
}

/** 検索の当たり（隠れたタブにあるものを見落とさないように、両方をまとめて出す） */
function SearchResults({ s, view }: { s: TaskListState; view: BoardView }) {
  if (isEmptyView(view)) {
    return (
      <EmptyState icon={SearchX} title="見つかりません">
        番号・名前・取消の理由・ステップの文・参考資料のメモ・タスク候補の名前で探します。資料の中身はノートの検索で探せます。
      </EmptyState>
    );
  }
  return (
    <>
      {view.pending.length > 0 && <PendingSection s={s} pending={view.pending} />}
      {view.phases.length > 0 && (
        <>
          <ResultHead tab="tasks" count={taskCount(view)} />
          <PhaseList s={s} phases={view.phases} />
        </>
      )}
      {view.candidates && (
        <>
          <ResultHead tab="candidates" count={candidateCount(view)} actions={<AddCandidateButton s={s} heading={null} />} onContextMenu={(e) => s.menu.open(e, { kind: "candidates" })} />
          <CandidateList s={s} candidates={view.candidates} />
        </>
      )}
    </>
  );
}

function TaskListBody({ s }: { s: TaskListState }) {
  const { view } = s;
  if (s.waiting) return <p className="task-list-note muted small">探しています…</p>;
  if (!view) return null;
  if (s.searching) return <SearchResults s={s} view={view} />;
  return s.tab === "tasks" ? <TasksTab s={s} view={view} /> : <CandidatesTab s={s} view={view} />;
}

/**
 * ツールパネルの「タスク」の一覧（上に検索、下に「タスク」「タスク候補」のタブ。検索の間はタブをなくして両方の当たりを出す。目立たせる行が隠れていればスクロールする。
 * 候補のタブを見ている間は動かさず、「タスク」のタブに移ったときに動かす）
 */
export function TaskList({ nav, ...place }: { nav: TaskNav } & TaskListPlace) {
  const s = useTaskList(nav, place);
  const bodyRef = useRef<HTMLDivElement>(null);
  const tabs = useTabs({ keys: LIST_TABS, value: s.tab, onChange: s.setTab, label: "タスクの一覧" });
  // 検索を始めただけでは動かさない（候補のタブから探したときに、当たりの先頭が見えなくなるため）
  const active = place.visible && !place.windowed && s.tab === "tasks";
  useHighlightScroll({ bodyRef, active, highlighted: [...s.highlighted], chats: s.visibleChats, visibleIds: s.visibleIds, projectId: s.projectId });
  return (
    <div className="tasks-list">
      <div className="tasks-toolbar">
        <SearchField className="tasks-search" value={s.query} onChange={s.setQuery} placeholder="番号・名前・ステップ・メモで探す" label="タスクを探す" />
      </div>
      {!s.searching && <TaskListTabs s={s} tabs={tabs} counts={s.view && { tasks: taskCount(s.view), candidates: candidateCount(s.view) }} />}
      {/* タブを替えたら、上から見せる */}
      <div key={s.tab} className="tasks-body" ref={bodyRef} {...(s.searching ? {} : tabs.panelProps(s.tab))}>
        <ErrorText message={s.board.error} onRetry={s.board.loaded ? undefined : s.retry} />
        <TaskListBody s={s} />
      </div>
      <TaskListMenu s={s} />
    </div>
  );
}
