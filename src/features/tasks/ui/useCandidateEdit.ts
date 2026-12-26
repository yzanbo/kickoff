import { useEffect, useRef, useState } from "react";
import { ancestorsOf } from "@shared/foundation/path";
import { candidateNotePath } from "@shared/tasks/names";
import { readFold, setFold } from "@/foundation/ui/hooks/useFold";
import { useLatest } from "@/foundation/ui/hooks/useLatest";
import type { InlineNameEnd } from "@/foundation/ui/kit/InlineName";
import type { useContextMenu } from "@/foundation/ui/kit/useContextMenu";
import { afterPress, watchPress } from "@/foundation/ui/lib/pointerPress";
import { afterRowRename, openInDocsWindow } from "@/features/notes/ui";
import type { BoardView } from "./boardModel";
import { createCandidate, renameCandidate, reportMissing } from "./candidateActions";
import { afterCreated, afterPendingRename, isEditShown, isOnBoard, movedMenuTarget, opensDocument, renamedCandidatePath, retryName, type CandidateEdit, type CandidateKind, type RenameOutcome } from "./candidateEditModel";
import type { CandidateMove } from "./candidateMoveModel";
import { foldKey } from "./list/foldModel";
import { currentTaskBoard } from "./stores";
import type { TaskScreen } from "./taskScreenModel";
import type { ListMenuTarget } from "./useTaskScreen";

/** 一覧で見えるところまで動かす行（focus = 名前を書き終えたので、ピントも戻す）。頼むたびに新しいものにする */
export interface CandidateReveal {
  path: string;
  focus: boolean;
}

interface CandidateEditInput {
  projectId: number;
  /** 利用者に見えているか（閉じたツールパネル・裏のタブの中は、部品が残っていても false） */
  visible: boolean;
  screen: TaskScreen;
  /** 一覧に出しているもの（一覧・検索の結果を待っている間は null） */
  view: BoardView | null;
  menu: ReturnType<typeof useContextMenu<ListMenuTarget>>;
  /** 「タスク候補」のタブに切り替える（検索はやめる） */
  showCandidates: () => void;
  /** 検索の結果のパスを付け替える */
  followFound: (move: CandidateMove) => void;
}

const KEPT: RenameOutcome = { result: "kept" };

/** そのフォルダと親のフォルダのうち、閉じているものを開く（覚えも開くにする。覚えのないものは、はじめから開いている） */
function openFolders(projectId: number, path: string): void {
  for (const heading of ancestorsOf(path)) {
    const key = foldKey.heading(projectId, heading);
    if (readFold("tasks", key) === false) setFold("tasks", key, true);
  }
}

/**
 * タスク候補・フォルダを作る・名前を変える。どちらも一覧の行で名前を書いてもらう（作るときは仮の名前ですぐ作る）。書いている行は、タブを替えると一覧が作り直されるので画面の側で持つ。
 * 名前の変更の途中（pending）に頼まれた次の操作は、済むのを待ち、変わった名前に読み替えてから始める
 */
export function useCandidateEdit({ projectId, visible, screen, view, menu, showCandidates, followFound }: CandidateEditInput) {
  const [edit, setEdit] = useState<CandidateEdit | null>(null);
  const [reveal, setReveal] = useState<CandidateReveal | null>(null);
  const shown = edit && isEditShown(edit, screen, view);
  const away = screen === "tasks" || screen === "detail";
  // 書いている行が出ていなければ、書いていないものとして渡す（書き始める前に消された行の覚えが、次の入力を止めないように）
  const latest = useLatest({ projectId, visible, away, writing: edit !== null && shown !== false, menu });
  const pending = useRef<{ projectId: number; outcome: Promise<RenameOutcome> } | null>(null);
  const lastId = useRef(0);
  const mounted = useRef(false);
  useEffect(() => {
    watchPress();
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  /** 応答が届いたとき、頼んだ画面がまだ見えているか（離れた・ツールパネルを閉じたなら、一覧と開閉の覚えを直すだけにして、画面は変えない） */
  const here = () => mounted.current && latest.current.visible && latest.current.projectId === projectId;

  // 書いている行が一度出たあとで出なくなったら（⌘K でほかのタスクを開いた・消された・親のフォルダの名前が変わった）片付ける。戻ってきたときに欄が開いたまま残らないように。
  // 「一度出たあとで」とするのは、作った直後に、一覧・タブ・検索の文がそろって描かれる前の 1 回で片付けないため。開く入口の側には書かない（入口が増えても直さなくてよい）
  const [seenId, setSeenId] = useState(0);
  if (edit && shown && seenId !== edit.id) setSeenId(edit.id);
  if (edit && (edit.projectId !== projectId || (shown === false && seenId === edit.id))) setEdit(null);
  // 一覧から離れたら、スクロールとピントを待つのもやめる
  const [place, setPlace] = useState({ away, projectId });
  if (place.away !== away || place.projectId !== projectId) {
    setPlace({ away, projectId });
    if (away) setReveal(null);
  }

  const begin = (kind: CandidateKind, path: string, created: boolean) => {
    lastId.current += 1;
    setEdit({ id: lastId.current, projectId, kind, path, round: 0, created });
  };

  /** 途中の名前の変更が済むのを待ち、頼まれたパスを読み替える（やめるなら null） */
  const settle = async (path: string | null): Promise<{ path: string | null } | null> => {
    const running = pending.current;
    if (running?.projectId !== projectId) return { path };
    const next = afterPendingRename(await running.outcome, path);
    return next.stop ? null : { path: next.path };
  };

  /** 欄を閉じる。ほかの所を押したのでなければ、その行へピントを戻す */
  const close = (target: CandidateEdit, path: string, end: InlineNameEnd) => {
    setEdit((now) => afterRowRename(now, target.path, "done", ""));
    if (end !== "blur" && here()) setReveal({ path, focus: true });
  };
  const openDocument = (path: string) => openInDocsWindow(projectId, candidateNotePath(path));
  const openCreated = (target: CandidateEdit, path: string, end: InlineNameEnd) => {
    if (opensDocument(target, end) && here()) openDocument(path);
  };

  const rename = async (target: CandidateEdit, typed: string, end: InlineNameEnd): Promise<RenameOutcome> => {
    const { kind, path: from } = target;
    if (end === "blur") await afterPress();
    const to = renamedCandidatePath(kind, from, typed);
    if (to === null) {
      close(target, from, end);
      openCreated(target, from, end);
      return KEPT;
    }
    const result = await renameCandidate(projectId, kind, from, to);
    if (result === "taken") {
      // 待つ間に離れていたら、書き直しにせず元の名前で終える（隠れた画面では欄にピントが入らず、開いたまま残って次の入力を止める）
      const next = here() ? "taken" : "done";
      setEdit((now) => afterRowRename(now, from, next, typed));
      return { result };
    }
    if (result === null) {
      close(target, from, end);
      return KEPT;
    }
    const { path } = result;
    followFound({ projectId, from, to: path, toProjectId: projectId });
    const open = latest.current.menu.menu;
    const menuTarget = open && here() ? movedMenuTarget(open.value, from, path) : null;
    if (open && menuTarget) latest.current.menu.openAt(open.at, menuTarget);
    close(target, path, end);
    openCreated(target, path, end);
    return { result: "renamed", from, to: path };
  };

  /** 書いた名前に決めた（変更の途中として覚える。続けて押したボタンの操作は、これを待つ） */
  const submit = (target: CandidateEdit, typed: string, end: InlineNameEnd) => {
    const running = { projectId, outcome: rename(target, typed, end) };
    pending.current = running;
    void running.outcome.finally(() => {
      if (pending.current === running) pending.current = null;
    });
  };

  return {
    /** 名前を書いている行 */
    editing: edit?.projectId === projectId ? edit : null,
    reveal,
    /** 動かし終えた・待つのをやめた */
    revealed: () => setReveal(null),
    submit,
    /** 名前を変えずに終えた・やめた。同じ名前で断られたまま Enter を押したなら、書いた名前でもう一度確かめて知らせる */
    cancel: (target: CandidateEdit, end: InlineNameEnd, typed: string) => {
      const again = retryName(target, end, typed);
      if (again !== null) return submit(target, again, end);
      close(target, target.path, end);
      openCreated(target, target.path, end);
    },
    /** heading のフォルダ（null は直下）に作り、見せて、名前を書き始める */
    create: async (kind: CandidateKind, heading: string | null) => {
      const next = await settle(heading);
      const path = next && (await createCandidate(projectId, kind, next.path));
      if (path === null) return;
      const then = afterCreated({ here: here(), writing: latest.current.writing });
      if (then === "leave") return;
      openFolders(projectId, path);
      if (then === "show") return;
      showCandidates();
      begin(kind, path, true);
      setReveal({ path, focus: false });
    },
    startRename: async (kind: CandidateKind, path: string) => {
      const next = await settle(path);
      // 待つ間に一覧から離れていたら書き始めない（出ていない行の覚えが残り、一覧に戻ったときに欄が開く）
      if (!next?.path || !here() || latest.current.away) return;
      // 描き直しを待たずに分かるように、店の一覧で見る
      if (isOnBoard(currentTaskBoard(projectId), kind, next.path)) begin(kind, next.path, false);
      else reportMissing(projectId, kind, next.path);
    },
    /** 候補の .md を資料のウィンドウで開く（親のフォルダの名前を変えている途中なら、済んでから、変わった場所で。前の場所で開くと、ファイルが見つからない） */
    open: async (path: string) => {
      const next = await settle(path);
      if (next?.path && here()) openDocument(next.path);
    },
  };
}
