import { useState } from "react";
import { candidateNotePath } from "@shared/tasks/names";
import { queryWords } from "@shared/tasks/search";
import { TASK_SEARCH_MAX, type CandidateItem, type PendingFolder, type TaskSearchResult, type TaskSummary } from "@shared/tasks/types";
import { useDebouncedSearch } from "@/foundation/ui/hooks/useDebouncedSearch";
import { useSetting } from "@/foundation/ui/hooks/useSetting";
import { useContextMenu } from "@/foundation/ui/kit/useContextMenu";
import { openInDocsWindow } from "@/features/notes/ui";
import { tasksApi } from "./api";
import { boardView } from "./boardModel";
import { useFoundCandidates } from "./useFoundCandidates";
import { importPendingFolders, trashPendingFolder } from "./list/pendingActions";
import { needsImportConfirm } from "./list/pendingModel";
import { listTabMarksOf } from "./list/taskTabsModel";
import { useTaskHighlight } from "./list/useTaskHighlight";
import { reloadTaskBoard, useTaskBoard } from "./stores";
import type { ListTab } from "./storedListTab";
import { candidateToTask } from "./taskActions";
import { placeSettingsOf, showTask } from "./taskPlace";
import { pressTab, screenOf } from "./taskScreenModel";
import { useCandidateEdit } from "./useCandidateEdit";
import { useTaskChatFollow } from "./useTaskChatFollow";
import { markWaitsEndedSeen } from "./waits/waitActions";

/** 右クリックしたもの */
export type ListMenuTarget =
  | { kind: "task"; task: TaskSummary }
  | { kind: "candidate"; item: CandidateItem }
  | { kind: "pending"; folder: PendingFolder }
  /** 「タスク候補」のタブ・検索の間の見出しの行・候補の一覧の空いている所（直下に作る） */
  | { kind: "candidates" }
  /** タスク候補の中のフォルダの行（heading はタスク候補のフォルダからの相対） */
  | { kind: "folder"; heading: string };

/** 打つのが止まってから探すまで（ms） */
const SEARCH_DELAY_MS = 250;

const NO_TASKS: readonly TaskSummary[] = [];

/** 画面を出している所（TasksViewPage から） */
export interface TaskScreenPlace {
  projectId: number;
  /** 画面だけの別ウィンドウ（灰色の地だけ。まとまりを一時的に開かず、スクロールもしない） */
  windowed: boolean;
  /** 利用者に見えているか（閉じたツールパネル・裏のタブの中は false） */
  visible: boolean;
  /** 見ている 1 件を、選んだチャットのタスクへ合わせて切り替えるか（ツールパネルとその別ウィンドウ） */
  follows: boolean;
}

/**
 * タスクの画面の状態と操作（一覧と 1 件の画面のどちらでも要るもの）: 見せているもの（taskScreenModel）・一覧の店・検索（空でなければコアで探し、届くまで前の絞り込みのまま）・
 * タブの件数と印・右クリック・タスク候補と取り込み待ちの操作。まとまりの開閉と行の点は、一覧だけが使うので list/useTaskList が足す
 */
export function useTaskScreen({ projectId, windowed, visible, follows }: TaskScreenPlace) {
  const place = windowed ? "window" : "panel";
  const settings = placeSettingsOf(place, projectId);
  const [open, setOpen] = useSetting(settings.open);
  // 見ていたタブは覚える（チャットに合わせて自動では替えない。見ていないほうに見てほしいものがあれば、タブに印を出す）
  const [tab, setTab] = useSetting(settings.tab);
  const [query, setQuery] = useState("");
  const menu = useContextMenu<ListMenuTarget>();
  const screen = screenOf({ open, tab, query });
  // 1 件を開いたら検索をやめる（入口が多いので、開いた側ではなくここで）
  if (screen === "detail" && query !== "") setQuery("");

  // 候補を見ている間は、戻り先の 1 件をチャットに合わせて替えない（1 件を開いていないものとして渡す）
  const { cancelFollow } = useTaskChatFollow({ enabled: follows, visible, projectId, open: screen === "detail" ? open : 0, switchTo: (number) => showTask(place, projectId, number) });

  const board = useTaskBoard(projectId);
  const search = useDebouncedSearch(
    query,
    // 長すぎる文はコアが断る（断られると何も出せない）ので、上限までを送る
    (q) => tasksApi("GET /api/projects/:projectId/task-search", { params: { projectId }, query: { q: q.slice(0, TASK_SEARCH_MAX) } }).then((r) => [r]),
    SEARCH_DELAY_MS,
    board.data,
  );
  const searching = screen === "search";
  const found = useFoundCandidates(projectId, search.results[0] ?? null);
  const hits: TaskSearchResult | null = searching ? found.hits : null;
  // 初めての検索の結果が届くまでは出さない（全部を出してから絞ると行が跳ねる）
  const view = board.data && (!searching || hits) ? boardView(board.data, hits, queryWords(query)) : null;
  const { visible: visibleIds, chats: visibleChats, highlighted } = useTaskHighlight(projectId);
  const tabMarks = listTabMarksOf({
    screen,
    open,
    windowed,
    taskNumbers: (board.data?.tasks ?? NO_TASKS).map((t) => t.number),
    highlighted,
    pending: board.data?.pending.length ?? 0,
    proposals: (board.data?.candidates ?? []).reduce((n, i) => n + i.pending_proposals, 0),
  });

  /** 1 件を見せるだけ（AI が開いた。利用者が見たことにしない） */
  const revealTask = (number: number) => {
    cancelFollow();
    showTask(place, projectId, number);
  };
  /** 利用者が 1 件を開く（一覧の行・⌘K・知らせの「開く」・番号のチップ）。「✓ 待ちが終わりました」を消すのはここだけ */
  const openTask = (number: number) => {
    revealTask(number);
    markWaitsEndedSeen(projectId, number);
  };
  /** 「タスク候補」のタブを見せる（開いている 1 件は残すので、「タスク」を押せば戻れる。pressTab は押した時点の 1 件を書き戻すので、応答を待ったあとには使えない） */
  const showCandidates = () => {
    cancelFollow();
    setTab("candidates");
    setQuery("");
  };
  const edit = useCandidateEdit({ projectId, screen, view, menu, showCandidates, followFound: found.follow });
  const openCandidate = (item: CandidateItem) => openInDocsWindow(projectId, candidateNotePath(item.path));
  return {
    projectId,
    windowed,
    visible,
    /** 見せているもの */
    screen,
    /** 開いている 1 件（0 = なし。候補を見ている間も、戻り先として残る） */
    open,
    /** 見ているタブ（検索の間は、検索をやめたら戻る先） */
    tab,
    /** タブを押したとき（検索はやめる） */
    pressTab: (key: ListTab) => {
      cancelFollow();
      const next = pressTab({ open, tab, query }, key);
      setOpen(next.open);
      setTab(next.tab);
      setQuery(next.query);
    },
    /** 1 件の画面から一覧へ戻る */
    back: () => {
      cancelFollow();
      setOpen(0);
    },
    openTask,
    revealTask,
    /** 一覧を見せる（pressTab は、候補のタブから押すと前の 1 件に戻るので使えない） */
    showList: () => {
      cancelFollow();
      setOpen(0);
      setTab("tasks");
      setQuery("");
    },
    board,
    query,
    setQuery,
    searching,
    /** 検索の結果を待っている（初めての検索で、まだ何も出していない） */
    waiting: searching && hits === null && search.loading,
    view,
    /** タブの印 */
    tabMarks,
    /** 灰色の地を付けるタスクの番号（いま見えているチャットのタスク。並びは中央のチャットのタスクが先） */
    highlighted,
    /** いま見えているチャット（並びの順。スクロールの行き先で、選び直したチャットのタスクを引く） */
    visibleChats,
    /** いま見えているチャットの ID（並びの順。visibleChats にまだないものは読めていない = スクロールは行き先が決まらなくても待つ） */
    visibleIds,
    /** 読めなかった一覧を読み直す */
    retry: () => reloadTaskBoard(projectId),
    menu,
    openCandidate,
    /** タスク候補・フォルダを作る・名前を変える（一覧の行で名前を書く） */
    edit,
    /** 候補をタスク化して、その 1 件の画面を開く */
    makeTask: async (item: CandidateItem) => {
      const detail = await candidateToTask(projectId, item);
      if (detail) openTask(detail.task.number);
    },
    /** 取り込み待ちを 1 つ取り込んで、その 1 件の画面を開く（名前が変わるときだけ確かめる） */
    importFolder: async (folder: PendingFolder) => {
      const number = (await importPendingFolders(projectId, [folder], { confirm: needsImportConfirm(folder) }))?.imported[0];
      if (number !== undefined) openTask(number);
    },
    /** 取り込み待ちをまとめて取り込む（番号・名前・状態・つなぐチャットを確かめてから。一覧のまま） */
    importAll: (list: readonly PendingFolder[]) => importPendingFolders(projectId, list, { confirm: true }),
    trashPending: (folder: PendingFolder) => trashPendingFolder(projectId, folder),
  };
}

export type TaskScreenView = ReturnType<typeof useTaskScreen>;
