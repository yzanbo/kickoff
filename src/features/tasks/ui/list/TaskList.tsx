import "./TaskList.css";
import { ClipboardList, Plus, SearchX } from "lucide-react";
import { EmptyState } from "@/foundation/ui/kit/EmptyState";
import { ErrorText } from "@/foundation/ui/kit/ErrorText";
import { IconButton } from "@/foundation/ui/kit/IconButton";
import { SearchField } from "@/foundation/ui/kit/SearchField";
import { isEmptyView } from "@/features/tasks/ui/boardModel";
import type { TaskNav } from "@/features/tasks/ui/taskNav";
import { TaskListMenu } from "./TaskListMenu";
import { CandidateSection, StateSection } from "./TaskListSections";
import { PendingSection } from "./TaskPendingSection";
import { useTaskList, type TaskListState } from "./useTaskList";

/** 一覧の中身（読み込み中・空・検索の当たりなし・まとまり） */
function TaskListBody({ s }: { s: TaskListState }) {
  const { view } = s;
  if (s.waiting) return <p className="task-list-note muted small">探しています…</p>;
  if (!view) return null;
  if (isEmptyView(view)) {
    return s.searching ? (
      <EmptyState icon={SearchX} title="見つかりません">
        番号・名前・取消の理由・ステップの文・参考資料のメモ・タスク候補の名前で探します。資料の中身はノートの検索で探せます。
      </EmptyState>
    ) : (
      <EmptyState
        icon={ClipboardList}
        title="タスクはまだありません"
        actions={
          <button type="button" className="btn" data-size="sm" onClick={() => void s.add()}>
            タスク候補を入れる
          </button>
        }
      >
        「＋」でタイトルを書くと、ノートのフォルダの「タスク/タスク候補/」に候補の .md ができます。候補の右クリックの「タスク化する」で番号付きのフォルダができ、調べたことや資料をそこに置けます。
      </EmptyState>
    );
  }
  return (
    <>
      {view.pending.length > 0 && <PendingSection s={s} pending={view.pending} />}
      {view.candidates && <CandidateSection s={s} candidates={view.candidates} />}
      {view.groups.map((group) => (
        <StateSection key={group.state} s={s} group={group} />
      ))}
    </>
  );
}

/** ツールパネル・チャットの右の欄の「タスク」の一覧（上に検索と「＋」、下に取り込み待ち・タスク候補・状態のまとまり） */
export function TaskList({ nav }: { nav: TaskNav }) {
  const s = useTaskList(nav);
  return (
    <div className="tasks-list">
      <div className="tasks-toolbar">
        <SearchField className="tasks-search" value={s.query} onChange={s.setQuery} placeholder="番号・名前・ステップ・メモで探す" label="タスクを探す" />
        <IconButton icon={Plus} label="タスク候補を入れる" onClick={() => void s.add()} />
      </div>
      <div className="tasks-body">
        <ErrorText message={s.board.error} onRetry={s.board.loaded ? undefined : s.retry} />
        <TaskListBody s={s} />
      </div>
      <TaskListMenu s={s} />
    </div>
  );
}
