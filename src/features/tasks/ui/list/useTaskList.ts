import { useState } from "react";
import { hasStateHeads, TASK_PHASES, TASK_STATES, taskPhaseOf } from "@shared/chat/chatTask";
import { candidateNotePath } from "@shared/tasks/names";
import { queryWords } from "@shared/tasks/search";
import { TASK_SEARCH_MAX, type CandidateItem, type PendingFolder, type TaskSearchResult, type TaskSummary } from "@shared/tasks/types";
import { useDebouncedSearch } from "@/foundation/ui/hooks/useDebouncedSearch";
import { useSetting } from "@/foundation/ui/hooks/useSetting";
import { useContextMenu } from "@/foundation/ui/kit/useContextMenu";
import { openInDocsWindow } from "@/features/notes/ui";
import { tasksApi } from "@/features/tasks/ui/api";
import { boardView } from "@/features/tasks/ui/boardModel";
import { storage } from "@/features/tasks/ui/storage";
import { reloadTaskBoard, useTaskBoard } from "@/features/tasks/ui/stores";
import { addCandidateItem, candidateToTask } from "@/features/tasks/ui/taskActions";
import type { TaskNav } from "@/features/tasks/ui/taskNav";
import { useTaskChatStates } from "@/features/tasks/ui/useTaskChatStates";
import { foldKey } from "./foldModel";
import { importPendingFolders, trashPendingFolder } from "./pendingActions";
import { needsImportConfirm } from "./pendingModel";
import { listTabMarksOf } from "./taskTabsModel";
import { useTaskFolds } from "./useTaskFolds";
import { useTaskHighlight } from "./useTaskHighlight";

/** 右クリックした行 */
export type ListMenuTarget =
  | { kind: "task"; task: TaskSummary }
  | { kind: "candidate"; item: CandidateItem }
  | { kind: "pending"; folder: PendingFolder }
  /** 「タスク候補」のタブと、検索の間の見出しの行 */
  | { kind: "candidates" }
  /** タスク候補の中のフォルダの行（heading はタスク候補のフォルダからの相対） */
  | { kind: "folder"; heading: string };

/** 打つのが止まってから探すまで（ms） */
const SEARCH_DELAY_MS = 250;

const NO_TASKS: readonly TaskSummary[] = [];

/** 一覧を出している所（TasksViewPage から） */
export interface TaskListPlace {
  /** 画面だけの別ウィンドウ（灰色の地だけ。まとまりを一時的に開かず、スクロールもしない） */
  windowed: boolean;
  /** 利用者に見えているか（閉じたツールパネル・裏のタブの中は false。スクロールしない） */
  visible: boolean;
}

/**
 * タスクの一覧の状態と操作: 一覧の店・検索（空でなければコアで探し、届くまで前の絞り込みのまま）・まとまりの開閉（検索の間は開いて見せ、目立たせる行のまとまりは一時的に開く。./useTaskFolds.ts）・
 * 「タスク」「タスク候補」のタブ・右クリック・タスク候補とフォルダの行の「＋」・行を押したとき（タスクは同じ欄で 1 件の画面、タスク候補はそのノート）・行の点（つながるチャットの状態。チャットの一覧の店から）
 */
export function useTaskList(nav: TaskNav, { windowed }: TaskListPlace) {
  const { projectId } = nav;
  const board = useTaskBoard(projectId);
  const [query, setQuery] = useState("");
  const search = useDebouncedSearch(
    query,
    // 長すぎる文はコアが断る（断られると何も出せない）ので、上限までを送る
    (q) => tasksApi("GET /api/projects/:projectId/task-search", { params: { projectId }, query: { q: q.slice(0, TASK_SEARCH_MAX) } }).then((r) => [r]),
    SEARCH_DELAY_MS,
    board.data,
  );
  const searching = query.trim() !== "";
  const hits: TaskSearchResult | null = searching ? (search.results[0] ?? null) : null;
  // 初めての検索の結果が届くまでは出さない（全部を出してから絞ると行が跳ねる）
  const view = board.data && (!searching || hits) ? boardView(board.data, hits, queryWords(query)) : null;
  const headings = board.data?.candidate_headings ?? [];
  const keys = [
    ...[foldKey.pending(projectId), foldKey.closed(projectId)],
    ...headings.map((h) => foldKey.heading(projectId, h)),
    ...TASK_PHASES.map((p) => foldKey.phase(projectId, p)),
    ...TASK_STATES.filter((s) => hasStateHeads(taskPhaseOf(s))).map((s) => foldKey.state(projectId, s)),
  ];
  const { visible, chats: visibleChats, highlighted } = useTaskHighlight(projectId);
  const folds = useTaskFolds({ projectId, keys, searching, windowed, tasks: board.data?.tasks ?? NO_TASKS, visible, highlighted });
  // 見ていたタブは覚える（チャットに合わせて自動では替えない。見ていないほうに見てほしいものがあれば、タブに印を出す）
  const [tab, setTab] = useSetting(windowed ? storage.settings.windowListTab(projectId) : storage.settings.panelListTab(projectId));
  const tabMarks = listTabMarksOf({
    tab,
    windowed,
    taskNumbers: (board.data?.tasks ?? NO_TASKS).map((t) => t.number),
    highlighted,
    pending: board.data?.pending.length ?? 0,
    proposals: (board.data?.candidates ?? []).reduce((n, i) => n + i.pending_proposals, 0),
  });
  const menu = useContextMenu<ListMenuTarget>();
  const { chatStates } = useTaskChatStates(projectId);

  const openCandidate = (item: CandidateItem) => openInDocsWindow(nav.projectId, candidateNotePath(item.path));
  return {
    projectId,
    board,
    query,
    setQuery,
    searching,
    tab,
    setTab,
    /** 見ていないタブの印 */
    tabMarks,
    /** 検索の結果を待っている（初めての検索で、まだ何も出していない） */
    waiting: searching && hits === null && search.loading,
    view,
    /** タスクの番号 → つながるチャット（アーカイブしていないもの）の状態（行の点） */
    chatStates,
    /** 灰色の地を付けるタスクの番号（いま見えているチャットのタスク。並びは中央のチャットのタスクが先） */
    highlighted,
    /** いま見えているチャット（並びの順。スクロールの行き先で、選び直したチャットのタスクを引く） */
    visibleChats,
    /** いま見えているチャットの ID（並びの順。visibleChats にまだないものは読めていない = スクロールは行き先が決まらなくても待つ） */
    visibleIds: visible,
    /** 読めなかった一覧を読み直す */
    retry: () => reloadTaskBoard(projectId),
    menu,
    /** まとまりが開いて見えるか（useTaskFolds） */
    isOpen: folds.isOpen,
    /** 見出しを押したとき（useTaskFolds） */
    toggle: folds.toggle,
    openTask: nav.openTask,
    openCandidate,
    /** 「＋」: タスク候補を作って開く（heading のフォルダの中。null は直下） */
    add: async (heading: string | null = null) => {
      const item = await addCandidateItem(projectId, heading);
      if (item) openCandidate(item);
    },
    /** 候補をタスク化して、その 1 件の画面を開く */
    makeTask: async (item: CandidateItem) => {
      const detail = await candidateToTask(projectId, item);
      if (detail) nav.openTask(detail.task.number);
    },
    /** 取り込み待ちを 1 つ取り込んで、その 1 件の画面を開く（名前が変わるときだけ確かめる） */
    importFolder: async (folder: PendingFolder) => {
      const number = (await importPendingFolders(projectId, [folder], { confirm: needsImportConfirm(folder) }))?.imported[0];
      if (number !== undefined) nav.openTask(number);
    },
    /** 取り込み待ちをまとめて取り込む（番号・名前・状態・つなぐチャットを確かめてから。一覧のまま） */
    importAll: (list: readonly PendingFolder[]) => importPendingFolders(projectId, list, { confirm: true }),
    trashPending: (folder: PendingFolder) => trashPendingFolder(projectId, folder),
  };
}

export type TaskListState = ReturnType<typeof useTaskList>;
