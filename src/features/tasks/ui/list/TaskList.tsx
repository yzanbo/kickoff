import "./TaskList.css";
import { useRef } from "react";
import { ClipboardList, SearchX } from "lucide-react";
import { EmptyState } from "@/foundation/ui/kit/EmptyState";
import { ErrorText } from "@/foundation/ui/kit/ErrorText";
import { SearchField } from "@/foundation/ui/kit/SearchField";
import { isEmptyView } from "@/features/tasks/ui/boardModel";
import type { TaskNav } from "@/features/tasks/ui/taskNav";
import { TaskListMenu } from "./TaskListMenu";
import { CandidateSection, TaskSection } from "./TaskListSections";
import { PendingSection } from "./TaskPendingSection";
import { useHighlightScroll } from "./useHighlightScroll";
import { useTaskList, type TaskListPlace, type TaskListState } from "./useTaskList";

/** 一覧の中身（読み込み中・空・検索の当たりなし・取り込み待ち → 「タスク候補」→「タスク」の大見出し） */
function TaskListBody({ s }: { s: TaskListState }) {
  const { view } = s;
  if (s.waiting) return <p className="task-list-note muted small">探しています…</p>;
  if (!view) return null;
  if (isEmptyView(view)) {
    if (s.searching) {
      return (
        <EmptyState icon={SearchX} title="見つかりません">
          番号・名前・取消の理由・ステップの文・参考資料のメモ・タスク候補の名前で探します。資料の中身はノートの検索で探せます。
        </EmptyState>
      );
    }
    // 空でもタスク候補の見出しの行は出す（右端の「＋」と右クリックで入れる・フォルダを作るため）
    return (
      <>
        {view.candidates && <CandidateSection s={s} candidates={view.candidates} />}
        <EmptyState icon={ClipboardList} title="タスクはまだありません">
          「タスク候補」の行の「＋」でタイトルを書くと、ノートのフォルダの「タスク/タスク候補/」に候補の .md ができます。候補の右クリックの「タスク化する」で番号付きのフォルダができ、調べたことや資料をそこに置けます。
        </EmptyState>
      </>
    );
  }
  return (
    <>
      {view.pending.length > 0 && <PendingSection s={s} pending={view.pending} />}
      {view.candidates && <CandidateSection s={s} candidates={view.candidates} />}
      {view.phases.length > 0 && <TaskSection s={s} phases={view.phases} />}
    </>
  );
}

/** ツールパネルの「タスク」の一覧（上に検索、下に取り込み待ち・タスク候補・タスクの大グループと状態のまとまり。目立たせる行が隠れていればスクロールする） */
export function TaskList({ nav, ...place }: { nav: TaskNav } & TaskListPlace) {
  const s = useTaskList(nav, place);
  const bodyRef = useRef<HTMLDivElement>(null);
  useHighlightScroll({ bodyRef, active: place.visible && !place.windowed, highlighted: [...s.highlighted], chats: s.visibleChats, visibleIds: s.visibleIds, projectId: s.projectId });
  return (
    <div className="tasks-list">
      <div className="tasks-toolbar">
        <SearchField className="tasks-search" value={s.query} onChange={s.setQuery} placeholder="番号・名前・ステップ・メモで探す" label="タスクを探す" />
      </div>
      <div className="tasks-body" ref={bodyRef}>
        <ErrorText message={s.board.error} onRetry={s.board.loaded ? undefined : s.retry} />
        <TaskListBody s={s} />
      </div>
      <TaskListMenu s={s} />
    </div>
  );
}
