// ノートの欄 1 つの状態と操作（1 つのプロジェクトの 1 つの置き場 = 1 つのフォルダの木。選択・複数選択・開いているフォルダ・新規作成の場所・名前の変更・ドラッグ・Finder から入れる。描くのは NoteSection）
import { useEffect, useEffectEvent, useRef, useState, type MouseEvent } from "react";
import type { LucideIcon } from "lucide-react";
import { ancestorsOf } from "@shared/foundation/path";
import { useFold } from "@/foundation/ui/hooks/useFold";
import { useMultiSelect } from "@/foundation/ui/hooks/useMultiSelect";
import { useContextMenu } from "@/foundation/ui/kit/useContextMenu";
import { openableFolders, topLevelPaths, visibleTreePaths, type TreeNode } from "@/foundation/ui/kit/list/treeModel";
import { openExternal } from "@/foundation/ui/external/native";
import { pathNaming } from "@/foundation/ui/pathNames";
import { useSetting } from "@/foundation/ui/hooks/useSetting";
import type { NoteArea } from "@shared/notes/areas";
import { isHiddenNotePath } from "@shared/notes/fileKinds";
import { useNoteList } from "@/features/notes/ui/store";
import { storage } from "@/features/notes/ui/storage";
import { showAiHiddenIntro } from "@/features/notes/ui/aiHiddenNotes";
import { buildNoteTree, filterNotes, parentOf } from "@/features/notes/ui/notePaths";
import type { NoteSectionFold } from "./noteSectionFold";
import { useNoteFolders } from "./useNoteFolders";
import { followMovedNote, useNoteActions } from "./useNoteActions";
import { dropNotes, transferNotes } from "./noteTransfer";
import { importDroppedFiles } from "./noteImport";
import { firstImportedFile, foldersShowingImported } from "./noteImportModel";
import type { NewNoteKind } from "@shared/notes/kinds";
import type { NoteDragData, NoteSectionRef } from "./noteMoveModel";
import type { NoteMoveTarget } from "./NoteListMenu";
import { creatableFolder, fixedReasonOf, type NoteMenuTarget } from "./noteRowModel";
import { hiddenRowCount, hiddenRowForcedOpen } from "./noteHiddenRowModel";
import { afterRowRename, type RowRename } from "./rowRename";
import { useNoteRowMarks } from "@/features/notes/ui/noteAddons";
import { useNoteTasks } from "@/features/notes/ui/noteTasks";

/** ノートの欄に渡すもの（どの画面に置くかは持たない。開く先・選んでいる欄・行き先の欄は置く側が渡す） */
export interface NoteSectionProps {
  /** 欄のプロジェクト（共通のノートなら見えないプロジェクト） */
  projectId: number;
  /** 欄の置き場（ふつうのノート / AI に見せないノート） */
  area: NoteArea;
  /** 見出しの名前とアイコン */
  title: string;
  icon: LucideIcon;
  fold: NoteSectionFold;
  /** ピントのあるペインで表示中のノートのパス（ほかの欄のノートなら ""） */
  shownPath: string;
  /** ノートを開く（newTab: 新しいタブ。ふだんはピントのあるペインで表示中のノートを入れ替え、書きかけをどうするか聞く） */
  onOpen: (projectId: number, area: NoteArea, path: string, newTab: boolean) => Promise<void>;
  /** 名前で探す文（置く側が 1 つ持ち、どの欄も同じ文で絞る） */
  query: string;
  /** 選んでいる欄か（ほかの欄を押したら、この欄で選んだ行を外す。キー操作の行き先はピントのある木） */
  active: boolean;
  onActivate: () => void;
  /** ノート・フォルダを作った（探している文を消す・隠した一覧を出す） */
  onCreated?: () => void;
  /** 右クリックの「〜へ移す」の行き先 */
  moveTargets: readonly NoteMoveTarget[];
  /** ノートがないときの案内 */
  emptyHint: string;
  /**
   * 持ち主の見出しの中の行として置く（AI に見せないノート）。行は持ち主の見出しが開いている間だけ描かれるので、閉じていても一覧を読み、件数のバッジを出す。
   * 探している間は当てはまるノートがあるときだけ開く
   */
  asRow?: boolean;
  /** 見出しの「…」に欄のゴミ箱を出す（共通のノートと共通の AI に見せないノート。プロジェクトの欄はプロジェクトの「ゴミ箱」の画面があるので出さない） */
  showTrash?: boolean;
  /** 欄の外（空の画面の「新しいノート」）で作ったノートの、名前を変え始める頼み。名前の変更が終わったら onRenameRequestTaken（残すと、欄を出し直したときにまた変え始める） */
  renameRequest?: string | null;
  onRenameRequestTaken?: () => void;
  /** キーの「新しいノート」（notes.newNote）で、見出しの「新しいノート」と同じ所に Markdown のノートを作る頼み。受け取ったら onNewNoteRequestTaken */
  newNoteRequest?: boolean;
  onNewNoteRequestTaken?: () => void;
}

/** ノートの欄の状態と操作（NoteSection が描く） */
export function useNoteSection(props: NoteSectionProps) {
  const { projectId, area, shownPath, query, active, onOpen } = props;
  const hidden = area === "ai_hidden";
  const asRow = props.asRow === true;
  const searching = query.trim() !== "";
  // 覚えた開閉（見えている開閉は、探している間の開き方を足して下で決める）
  const stored = useFold(props.fold.place, props.fold.key, { defaultOpen: props.fold.defaultOpen });
  // 隠しファイルを出すか（全プロジェクト・どの欄も同じ設定。tree/hiddenFiles.ts）
  const [showHidden] = useSetting(storage.settings.showHiddenFiles);
  // 閉じている欄はノートの一覧を読みに行かない（全ノートの画面はプロジェクトの数だけ欄が並ぶため。開いたときに読む）。
  // 探している間は欄を開くので読む。行は件数を出すので、閉じていても読む
  const shownList = useNoteList(projectId, asRow || stored.open || searching, area, showHidden);
  // 隠しファイルを出し始めて初めて読む間は、隠しファイルのない一覧を出しておく（「読み込み中…」に変えて木を消さない）
  const plainList = useNoteList(projectId, false, area);
  const list = showHidden && !shownList.loaded && plainList.loaded ? plainList : shownList;
  // 欄で選んでいる行（null = 表示中のノートに合わせる、"" = 何も選んでいない、パス = 押したフォルダ）。表示中のノートが変わったら合わせ直す
  const [picked, setPicked] = useState<string | null>(null);
  const [lastShown, setLastShown] = useState(shownPath);
  if (lastShown !== shownPath) {
    setLastShown(shownPath);
    setPicked(null);
  }
  const highlighted = picked ?? shownPath;
  const folders = useNoteFolders(projectId, area);
  const menu = useContextMenu<NoteMenuTarget>();
  // ドラッグを重ねている落とす先のフォルダ（"" は欄の根 = 欄ごと示す。null は重ねていない）
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<RowRename | null>(null);
  const fixedOf = fixedReasonOf(list.data?.fixed);
  // 隠しファイル・隠しフォルダは名前を変えない（見るだけ）。守るフォルダも変えない（理由は行の鍵とメニューに出す）
  const startRename = (path: string) => {
    if (!isHiddenNotePath(path) && fixedOf(path) === null) setRenaming({ path, round: 0 });
  };
  // 欄の外で作ったノートの名前を変え始める（一覧が届く前でも、届いて行ができたら欄になる）。欄は頼みを持った状態で初めて描かれることがあるので、null から比べる
  const renameRequest = props.renameRequest ?? null;
  const [lastRequest, setLastRequest] = useState<string | null>(null);
  if (lastRequest !== renameRequest) {
    setLastRequest(renameRequest);
    if (renameRequest !== null) startRename(renameRequest);
  }
  const takeRenameRequest = () => {
    if (renameRequest !== null) props.onRenameRequestTaken?.();
  };
  const endRename = () => {
    setRenaming(null);
    takeRenameRequest();
  };
  const [planning, setPlanning] = useState(false);
  const [trashOpen, setTrashOpen] = useState(false);

  const entries = list.data?.entries;
  const tree = buildNoteTree(entries ?? []);
  // 「フォルダをすべて開く / 閉じる」で扱うフォルダ（隠しフォルダは中を読まないので開かない）
  const dirs = openableFolders(tree);
  // 行の右のタスクの状態のバッジ（AI に見せないノートの欄には出さない）
  const { badgeOf } = useNoteTasks(projectId, area, entries);
  // 会議の録音中などの印（登録先が欄ごとに答える）
  const marks = useNoteRowMarks({ projectId, area });
  const found = searching ? filterNotes(entries ?? [], query, pathNaming, area) : null;
  // 行の件数のバッジ（探している間は当てはまる数）
  const count = asRow ? hiddenRowCount(entries, query, pathNaming) : null;
  // 探している間は閉じた欄も開いて見つかったものを見せる（行は当てはまるときだけ）。押すと見えている開閉を逆にする（探すのをやめると覚えた開閉に戻る）
  const open = asRow ? stored.open || hiddenRowForcedOpen(query, count) : stored.open || searching;
  const fold = { open, set: stored.set, toggle: () => stored.set(!open) };
  const dir = list.data?.dir ?? "";
  const hasNotes = Boolean(entries?.some((e) => !e.dir));
  const allPaths = (entries ?? []).map((e) => e.path);
  const multi = useMultiSelect(allPaths, () => (found ? found.map((e) => e.path) : visibleTreePaths(tree, folders.open)));
  const isSelected = (path: string) => (multi.selected.length > 0 ? multi.has(path) : highlighted === path);
  const nodesOf = (paths: readonly string[]) => paths.map((path) => ({ path, dir: entries?.find((e) => e.path === path)?.dir ?? false }));
  const clearPicks = () => {
    setPicked("");
    multi.clear();
  };

  // ほかの欄を押したら、この欄で選んだフォルダ・いくつかの行を外す（選んでいる行が欄をまたいで残らないように）
  const [wasActive, setWasActive] = useState(active);
  if (wasActive !== active) {
    setWasActive(active);
    if (!active) {
      setPicked(null);
      multi.clear();
    }
  }

  const select = async (path: string, newTab = false) => {
    await onOpen(projectId, area, path, newTab);
    folders.expand(ancestorsOf(path));
  };

  const actions = useNoteActions(projectId, area, {
    withHidden: showHidden,
    // 作ったら、欄を開いてその行を見せ、名前を変え始める（ノートは右に開く）
    onCreated: (path, isDir) => {
      props.onCreated?.();
      fold.set(true);
      if (isDir) {
        folders.expand(ancestorsOf(path));
        setPicked(path);
      } else void select(path, true);
      startRename(path);
    },
    onMoved: (from, to) => followMovedNote({ projectId, area, from, to }),
    // まとめてゴミ箱に入れると続けて呼ばれるので、いま覚えている値から外す
    onTrashed: (path) => folders.forget(path),
  });

  // 行で書いた名前に変える。同じ名前があれば、書いた名前のまま欄を開き直して書き直してもらう（待つ間に書き始めたほかの行の欄は閉じない）
  const rename = async (node: TreeNode, name: string) => {
    const result = await actions.renameTo(node.path, node.dir, name);
    setRenaming((now) => afterRowRename(now, node.path, result, name));
    if (result !== "taken") takeRenameRequest();
  };

  // 新しいノート・フォルダを作る場所: 右クリックした行（フォルダならその中、ノートならその入ったフォルダ）、なければ欄で選んでいる行（同じ決まり。何も選んでいなければ欄の根）
  // （隠しフォルダの中には作らず、その外の近いフォルダに）
  const folderForNew = (node: TreeNode | null) => {
    if (node) return creatableFolder(node.dir ? node.path : parentOf(node.path));
    if (!highlighted) return "";
    return creatableFolder(entries?.find((e) => e.path === highlighted)?.dir ? highlighted : parentOf(highlighted));
  };
  const reveal = (path: string) => openExternal({ kind: "reveal", path: path ? `${dir}/${path}` : dir });

  // 行を押した: ⌘ / Shift なら選ぶだけ（まだ何も選んでいなければ、いま選んでいる行も入れる）。ふつうのクリックは選んだものを外し、ノートは開き、フォルダは開閉して選ぶ
  // （隠しフォルダは中を読まないので、選ぶだけで開かない）
  const rowClick = (path: string, isDir: boolean, e: Pick<MouseEvent, "metaKey" | "ctrlKey" | "shiftKey">) => {
    if (multi.click(e, path, highlighted || null)) return;
    if (isDir) {
      setPicked(path);
      if (!isHiddenNotePath(path)) folders.toggle(path);
    } else {
      setPicked(null);
      void select(path);
    }
  };
  // 右クリック: 選んだいくつかの行の 1 つなら、選んでいるものすべてのメニュー。ほかの行なら選んだものを外して、その行のメニュー
  const rowMenu = (e: MouseEvent, node: TreeNode) => {
    e.stopPropagation();
    if (multi.has(node.path) && multi.selected.length > 1) return menu.open(e, { node, many: nodesOf(multi.selected) });
    multi.clear();
    menu.open(e, { node, many: null });
  };
  // 選んだ行をつかめば、選んでいるものすべてを運ぶ（フォルダとその中を両方選んでいれば、フォルダだけ。隠しファイル・守るフォルダは動かさないので運ばない）
  const dragPaths = (node: TreeNode) => (multi.has(node.path) && multi.selected.length > 1 ? topLevelPaths(multi.selected.filter((p) => !isHiddenNotePath(p) && fixedOf(p) === null)) : [node.path]);
  // 落とした: 同じ欄なら動かす、ほかの欄からならノートのチャットごと移す
  const section = { projectId, area };
  const dropInto = (drag: NoteDragData, folder: string) => dropNotes(section, actions.moveAllInto, drag, folder);
  // Finder から落とした: 入れたら欄を開いて入れたものを見せ（フォルダは木で広げる）、最初のファイルを新しいタブで開く
  const importFiles = (files: File[], folder: string, copy: boolean) =>
    void importDroppedFiles(section, files, folder, copy, (result) => {
      fold.set(true);
      folders.expand(foldersShowingImported(result.imported));
      const first = firstImportedFile(result.imported);
      if (first !== null) void select(first, true);
    });
  const moveTo = (target: NoteSectionRef, nodes: readonly { path: string }[]) => {
    multi.clear();
    void transferNotes(section, nodes.map((n) => n.path), target, "");
  };
  const openInNewTabs = async (paths: string[]) => {
    for (const path of paths) await onOpen(projectId, area, path, true);
  };
  // AI に見せないノートは、初めて欄を開く・作るときに説明を出す（出してから開く・作る）
  const intro = async () => {
    if (hidden) await showAiHiddenIntro();
  };
  const toggleFold = () => {
    if (fold.open) return fold.toggle();
    void intro().then(fold.toggle);
  };
  const createNote = (node: TreeNode | null, kind: NewNoteKind) => void intro().then(() => actions.createNote(folderForNew(node), kind));
  const createFolder = (node: TreeNode | null) => void intro().then(() => actions.createFolder(folderForNew(node)));
  // キーの「新しいノート」の頼み（先に片付けてから作る。作るのを待つ間に同じ頼みで 2 つ作らないように）
  // 欄は頼みを持った状態で初めて描かれることがあるので、同じ頼みを 2 回受けない（StrictMode の effect の流し直し）
  const newNoteTaken = useRef(false);
  const takeNewNoteRequest = useEffectEvent(() => {
    props.onNewNoteRequestTaken?.();
    createNote(null, "markdown");
  });
  useEffect(() => {
    if (props.newNoteRequest && !newNoteTaken.current) takeNewNoteRequest();
    newNoteTaken.current = props.newNoteRequest === true;
  }, [props.newNoteRequest]);
  return { actions, asRow, badgeOf, count, showHidden, clearPicks, createFolder, createNote, dir, dirs, dragPaths, dropInto, dropTarget, endRename, fixedOf, fold, folders, found, hasNotes, hidden, importFiles, isSelected, list, marks, menu, moveTo, multi, openInNewTabs, planning, rename, section, setTrashOpen, toggleFold, trashOpen, renaming, reveal, rowClick, rowMenu, setDropTarget, setPlanning, startRename, tree };
}
