import { useState } from "react";
import { isClosedState, TASK_STATES } from "@shared/chat/chatTask";
import { candidateNotePath } from "@shared/tasks/names";
import { queryWords } from "@shared/tasks/search";
import { TASK_SEARCH_MAX, type CandidateItem, type PendingFolder, type TaskSearchResult, type TaskState, type TaskSummary } from "@shared/tasks/types";
import { useDebouncedSearch } from "@/foundation/ui/hooks/useDebouncedSearch";
import { useFolds } from "@/foundation/ui/hooks/useFold";
import { useContextMenu } from "@/foundation/ui/kit/useContextMenu";
import { useProjectChatsWithNoteChats, useChatStates } from "@/features/chat/ui";
import { tasksApi } from "@/features/tasks/ui/api";
import { boardView } from "@/features/tasks/ui/boardModel";
import { taskChatStates } from "@/features/tasks/ui/chatDotModel";
import { reloadTaskBoard, useTaskBoard } from "@/features/tasks/ui/stores";
import { addCandidateItem, candidateToTask } from "@/features/tasks/ui/taskActions";
import { openNoteFrom, type TaskNav } from "@/features/tasks/ui/taskNav";
import { importPendingFolders, trashPendingFolder } from "./pendingActions";
import { needsImportConfirm } from "./pendingModel";
import { useTaskHighlight } from "./useTaskHighlight";

/** 右クリックした行 */
export type ListMenuTarget =
  | { kind: "task"; task: TaskSummary }
  | { kind: "candidate"; item: CandidateItem }
  | { kind: "pending"; folder: PendingFolder }
  /** 「タスク候補」の大見出しの行 */
  | { kind: "candidates" }
  /** タスク候補の中のフォルダの行（heading はタスク候補のフォルダからの相対） */
  | { kind: "folder"; heading: string };

/** 打つのが止まってから探すまで（ms） */
const SEARCH_DELAY_MS = 250;

/** まとまりの開閉の覚え（ui:fold の place "tasks" の中のキー。プロジェクトごとに覚える） */
export const foldKey = {
  pending: (projectId: number) => `${projectId}:pending`,
  candidates: (projectId: number) => `${projectId}:candidates`,
  tasks: (projectId: number) => `${projectId}:tasks`,
  closed: (projectId: number) => `${projectId}:candidates-closed`,
  heading: (projectId: number, heading: string) => `${projectId}:heading:${heading}`,
  state: (projectId: number, state: TaskState) => `${projectId}:state:${state}`,
};

/**
 * タスクの一覧の状態と操作: 一覧の店・検索（空でなければコアで探し、届くまで前の絞り込みのまま）・まとまりの開閉（検索の間は開いて見せる）・
 * 右クリック・タスク候補とフォルダの行の「＋」・行を押したとき（タスクは同じ欄で 1 件の画面、タスク候補はそのノート）・行の点（つながるチャットの状態。チャットの一覧の店から）
 */
export function useTaskList(nav: TaskNav) {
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
  const keys = [foldKey.pending(projectId), foldKey.candidates(projectId), foldKey.tasks(projectId), foldKey.closed(projectId), ...headings.map((h) => foldKey.heading(projectId, h)), ...TASK_STATES.map((s) => foldKey.state(projectId, s))];
  const folds = useFolds("tasks", keys);
  const isOpen = (key: string, defaultOpen = true) => searching || folds.isOpen(key, defaultOpen);
  const menu = useContextMenu<ListMenuTarget>();
  const chats = useProjectChatsWithNoteChats(projectId);
  const { stateOf } = useChatStates();
  const highlighted = useTaskHighlight(projectId);

  const openCandidate = (item: CandidateItem) => openNoteFrom(nav, candidateNotePath(item.path));
  return {
    projectId,
    board,
    query,
    setQuery,
    searching,
    /** 検索の結果を待っている（初めての検索で、まだ何も出していない） */
    waiting: searching && hits === null && search.loading,
    view,
    /** タスクの番号 → つながるチャット（アーカイブしていないもの）の状態（行の点） */
    chatStates: taskChatStates(chats, stateOf),
    /** 灰色の地を付けるタスクの番号（いま見えているチャットのタスク） */
    highlighted,
    /** 読めなかった一覧を読み直す */
    retry: () => reloadTaskBoard(projectId),
    menu,
    /** まとまりが開いているか（検索の間はいつも開いて見せる） */
    isOpen,
    /** 見えている開閉を逆にして覚える（検索の間に押すと、検索をやめたときにその開閉になる） */
    toggle: (key: string, defaultOpen = true) => folds.set(key, !isOpen(key, defaultOpen)),
    /** 状態のまとまりがはじめに開いているか（完了・取消は畳む） */
    stateOpenByDefault: (state: TaskState) => !isClosedState(state),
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
