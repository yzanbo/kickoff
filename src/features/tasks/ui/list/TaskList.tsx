import "./TaskList.css";
import { useRef, type MouseEvent, type ReactNode } from "react";
import { ClipboardList, Lightbulb, SearchX, type LucideIcon } from "lucide-react";
import { CANDIDATE_FOLDER_LABEL, TASK_ROOT_LABEL } from "@shared/tasks/pathNames";
import { EmptyState } from "@/foundation/ui/kit/EmptyState";
import { ErrorText } from "@/foundation/ui/kit/ErrorText";
import { SearchField } from "@/foundation/ui/kit/SearchField";
import { cx } from "@/foundation/ui/lib/cx";
import type { Tabs } from "@/foundation/ui/kit/tabs/useTabs";
import { candidateCount, hasCandidate, isEmptyView, taskCount, type BoardView } from "@/features/tasks/ui/boardModel";
import { LIST_TAB_LABELS, type ListTab } from "@/features/tasks/ui/storedListTab";
import type { TaskScreenView } from "@/features/tasks/ui/useTaskScreen";
import { CandidateList } from "./CandidateList";
import { AddCandidateButton } from "./TaskListTabs";
import { PendingSection } from "./TaskPendingSection";
import { PhaseList } from "./TaskPhaseSections";
import { useCandidateReveal } from "./useCandidateReveal";
import { useHighlightScroll } from "./useHighlightScroll";
import { useTaskList, type TaskListState } from "./useTaskList";

const TAB_ICONS: Record<ListTab, LucideIcon> = { tasks: ClipboardList, candidates: Lightbulb };

/** 「タスク」のタブ（取り込み待ち → 大グループ。どちらもなければ、候補から始める案内を空の大グループの上に出す） */
function TasksTab({ s, view }: { s: TaskListState; view: BoardView }) {
  const none = view.pending.length === 0 && view.phases.length === 0;
  return (
    <>
      {none && (
        <EmptyState
          className="tasks-start"
          icon={ClipboardList}
          title="タスクはまだありません"
          actions={
            <button type="button" className="btn" data-size="sm" onClick={() => s.pressTab("candidates")}>
              タスク候補を見る
            </button>
          }
        >
          右上の「新しいタスク候補」で候補を書き、候補の右クリックの「タスク化する」で番号付きのフォルダができます。調べたことや資料をそこに置けます。
        </EmptyState>
      )}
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
      右上のボタンか、空いている所の右クリックで、新しいタスク候補やフォルダを作れます。候補は、ノートの「{TASK_ROOT_LABEL}」の「{CANDIDATE_FOLDER_LABEL}」に .md でできます。
    </EmptyState>
  );
}

/** 検索の間の見出し（当たりを「タスク」と「タスク候補」に分ける） */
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
 * ツールパネルの「タスク」の一覧（上に検索、下に見ているタブの中身。検索の間は両方のタブの当たりを出す。目立たせる行が隠れていればスクロールする。
 * 候補のタブを見ている間は動かさず、「タスク」のタブに移ったときに動かす）。panelProps = タブの中身としての属性（検索の間はどちらのタブの中身でもないので省く）
 */
export function TaskList({ screen, panelProps }: { screen: TaskScreenView; panelProps?: ReturnType<Tabs<ListTab>["panelProps"]> }) {
  const s = useTaskList(screen);
  const bodyRef = useRef<HTMLDivElement>(null);
  // 検索を始めただけでは動かさない（候補のタブから探したときに、当たりの先頭が見えなくなるため）
  const active = s.visible && !s.windowed && s.tab === "tasks";
  useHighlightScroll({ bodyRef, active, highlighted: [...s.highlighted], chats: s.visibleChats, visibleIds: s.visibleIds, projectId: s.projectId });
  const candidates = s.screen === "candidates";
  // 空いている所の右クリック（直下に作る）。行・フォルダの見出しは自分のメニューを開いて既定の動きを止めるので、それで見分ける
  const openBlankMenu = (e: MouseEvent) => {
    if (!e.defaultPrevented) s.menu.open(e, { kind: "candidates" });
  };
  useCandidateReveal(bodyRef, s.edit.reveal, s.edit.revealed);
  return (
    <div className="tasks-list" {...panelProps}>
      <div className="tasks-toolbar">
        <SearchField className="tasks-search" value={s.query} onChange={s.setQuery} placeholder="番号・名前・ステップ・メモで探す" label="タスクを探す" />
      </div>
      {/* タブを替えたら、上から見せる */}
      <div key={s.tab} className={cx("tasks-body", candidates && "tasks-body-candidates")} ref={bodyRef} onContextMenu={candidates ? openBlankMenu : undefined}>
        <ErrorText message={s.board.error} onRetry={s.board.loaded ? undefined : s.retry} />
        <TaskListBody s={s} />
      </div>
    </div>
  );
}
