import { useEffect, useRef, type DragEvent, type HTMLAttributes } from "react";
import type { TreeNode } from "@/foundation/ui/kit/list/treeModel";
import { parentOf } from "@/features/notes/ui/notePaths";
import { startDragGhost } from "@/foundation/ui/kit/dragGhost";
import { readNoteArea } from "@shared/notes/areas";
import { canDropNotes, sameSection, type NoteDragData, type NoteSectionRef } from "./noteMoveModel";
import { canImportInto, importDropEffect } from "./noteImportModel";

/** ドラッグで運ぶノートの種類（ほかのドラッグと見分ける。中身は NoteDragData の JSON） */
const NOTE_DRAG_TYPE = "application/x-kickoff-note";

/** ドラッグで運んでいるノートか */
const isNoteDrag = (e: DragEvent) => e.dataTransfer.types.includes(NOTE_DRAG_TYPE);

/** Finder などから運んできたファイル・フォルダか（ノートの行のドラッグと見分ける） */
const isFileDrag = (e: DragEvent) => e.dataTransfer.types.includes("Files") && !isNoteDrag(e);

/** いま運んでいるノート・フォルダ（dragover の間は運ぶ中身を読めないので、つかんだときに覚える。null = 運んでいない） */
let dragging: NoteDragData | null = null;

/** その欄のその行を運んでいるか（運んでいる行は薄くする） */
export const isDraggingNote = (section: NoteSectionRef, path: string) => dragging !== null && sameSection(dragging, section) && dragging.paths.includes(path);

/** 落としたものから、運んできた欄とパスを読む（読めなければ null） */
function droppedNotes(e: DragEvent): NoteDragData | null {
  const raw = e.dataTransfer.getData(NOTE_DRAG_TYPE);
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return null;
    const { projectId, area, paths } = parsed as Record<string, unknown>;
    if (typeof projectId !== "number" || !Array.isArray(paths)) return null;
    const strings = paths.filter((p): p is string => typeof p === "string");
    return strings.length > 0 ? { projectId, area: readNoteArea(area), paths: strings } : null;
  } catch {
    return null;
  }
}

/** Finder のファイル・フォルダを落とした（ブラウザがファイルを開きに移らないよう既定の動きを止める。隠しフォルダへは入れない。⌥ なら写す） */
function dropFiles(e: DragEvent, folder: string, onImport: (files: File[], folder: string, copy: boolean) => void): void {
  e.preventDefault();
  e.stopPropagation();
  if (canImportInto(folder)) onImport(Array.from(e.dataTransfer.files), folder, e.altKey);
}

/** ドラッグを閉じたフォルダに重ねたまま、このくらい待つと開く（Finder と同じく、奥のフォルダへも落とせるように） */
const SPRING_OPEN_MS = 700;

interface DropHandlers {
  /** 落とす先の欄（プロジェクトと置き場。ほかの欄から運んできたら欄の間で動かす） */
  section: NoteSectionRef;
  /** ノート・フォルダ（まとめて運んだらいくつも。ほかの欄からのこともある）を、この欄のフォルダ（"" は根）へ落とした */
  onDropInto: (drag: NoteDragData, folder: string) => void;
  /** ドラッグを重ねている落とす先のフォルダ（"" は直下。null は重ねていない）。木の階層をまたいで 1 つなので、一覧の持ち主が持つ */
  onDropTarget: (folder: string | null) => void;
  /** Finder のファイル・フォルダを、この欄のフォルダ（"" は根）へ落とした（copy: ⌥ を押していた = 写す）。省けば受けない（入力欄の上の「ノート」は添付に任せる） */
  onImport?: (files: File[], folder: string, copy: boolean) => void;
}

type DragProps = Pick<HTMLAttributes<HTMLElement>, "draggable" | "onDragStart" | "onDragEnd" | "onDragOver" | "onDragLeave" | "onDrop">;

interface RowDragOptions extends DropHandlers {
  isOpen: (path: string) => boolean;
  onExpand: (path: string) => void;
  /** その行をつかんだときに運ぶもの（ノートのタブの一覧で選んだ行をつかめば、選んだものすべて。省けばその行だけ） */
  dragPaths?: (node: TreeNode) => string[];
}

/**
 * ノートの木の行のドラッグ（ノートのタブの木 `NoteTree` と入力欄の上の「ノート」の木 `NoteChipTree` で共通）。行をつかんでフォルダへ落とすと動かす
 * （ファイルの行に落とすと、そのファイルのあるフォルダへ。閉じたフォルダに重ねて待つと開く）。onImport を渡せば Finder のファイル・フォルダも同じ所へ落とせる。
 * 返す `rowProps(node)` を行の要素に広げる
 */
export function useNoteRowDrag({ section, isOpen, onExpand, onDropInto, onDropTarget, onImport, dragPaths }: RowDragOptions) {
  const folderOfNode = (node: TreeNode) => (node.dir ? node.path : parentOf(node.path));
  // 閉じたフォルダにドラッグを重ねて待ったら開く
  const spring = useRef<{ path: string; timer: number } | null>(null);
  const stopSpring = () => {
    if (spring.current) window.clearTimeout(spring.current.timer);
    spring.current = null;
  };
  const startSpring = (node: TreeNode) => {
    if (!node.dir || isOpen(node.path) || spring.current?.path === node.path) return;
    stopSpring();
    spring.current = { path: node.path, timer: window.setTimeout(() => onExpand(node.path), SPRING_OPEN_MS) };
  };
  useEffect(() => stopSpring, []);

  const rowProps = (node: TreeNode): DragProps => ({
    // 隠しファイル・隠しフォルダ（ignored）は動かさない（見るだけ）
    draggable: !node.ignored,
    onDragStart: (e) => {
      const paths = dragPaths?.(node) ?? [node.path];
      const data: NoteDragData = { projectId: section.projectId, area: section.area, paths };
      e.dataTransfer.setData(NOTE_DRAG_TYPE, JSON.stringify(data));
      e.dataTransfer.effectAllowed = "move";
      dragging = data;
      // 半透明の写しがカーソルに付いて動く（下の落とし先のフォルダの枠が透ける。まとめて運ぶときは右上に「n 件」）
      startDragGhost(e, { count: paths.length });
    },
    onDragEnd: () => {
      dragging = null;
      onDropTarget(null);
      stopSpring();
    },
    onDragOver: (e) => {
      const fromFinder = onImport !== undefined && isFileDrag(e);
      if (!isNoteDrag(e) && !fromFinder) return;
      e.stopPropagation();
      const folder = folderOfNode(node);
      // 落とせない所（同じ欄の自分自身・自分の中・いまあるフォルダ・隠しフォルダ）は、印を付けず、カーソルも「落とせない」にする
      if (!(fromFinder ? canImportInto(folder) : canDropNotes(dragging, section, folder))) {
        e.dataTransfer.dropEffect = "none";
        onDropTarget(null);
        stopSpring();
        return;
      }
      e.preventDefault();
      e.dataTransfer.dropEffect = fromFinder ? importDropEffect(e.altKey, e.dataTransfer.effectAllowed) : "move";
      onDropTarget(folder);
      startSpring(node);
    },
    onDragLeave: (e) => {
      // 行の中のアイコン・名前へ移っただけなら、重ねたまま（待つ時間をやり直さない）。落とす先の印は、次に重ねた所（行・一覧）が付け直す
      if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
      stopSpring();
    },
    onDrop: (e) => {
      const drag = droppedNotes(e);
      dragging = null;
      onDropTarget(null);
      stopSpring();
      if (onImport && isFileDrag(e)) return dropFiles(e, folderOfNode(node), onImport);
      if (!drag) return;
      e.preventDefault();
      e.stopPropagation();
      onDropInto(drag, folderOfNode(node));
    },
  });
  return { rowProps };
}

/** 欄の見出し・空いている所（木の外側）へ落とすと、欄の根へ動かす（Finder のファイル・フォルダは入れる）。欄の入れ物に広げる（行の上は行が受け取る） */
export function noteListDropProps({ section, onDropInto, onDropTarget, onImport }: DropHandlers): Omit<DragProps, "draggable" | "onDragStart" | "onDragEnd"> {
  return {
    onDragOver: (e) => {
      const fromFinder = onImport !== undefined && isFileDrag(e);
      if (!isNoteDrag(e) && !fromFinder) return;
      if (!fromFinder && !canDropNotes(dragging, section, "")) {
        e.dataTransfer.dropEffect = "none";
        onDropTarget(null);
        return;
      }
      e.preventDefault();
      // 欄の中の入れ物に重ねて置くこともある（入力欄の上の一覧）ので、外側の欄へは伝えない
      e.stopPropagation();
      if (fromFinder) e.dataTransfer.dropEffect = importDropEffect(e.altKey, e.dataTransfer.effectAllowed);
      onDropTarget("");
    },
    onDragLeave: (e) => {
      // 一覧の中の行へ移っただけなら、行が付け直す
      if (!e.currentTarget.contains(e.relatedTarget as Node | null)) onDropTarget(null);
    },
    onDrop: (e) => {
      onDropTarget(null);
      if (onImport && isFileDrag(e)) return dropFiles(e, "", onImport);
      const drag = droppedNotes(e);
      if (!drag) return;
      e.preventDefault();
      e.stopPropagation();
      onDropInto(drag, "");
    },
  };
}
