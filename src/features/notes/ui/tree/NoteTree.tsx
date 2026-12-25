import type { MouseEvent } from "react";
import { Lock } from "lucide-react";
import { noteExtensionOf } from "@shared/notes/kinds";
import { noteDatePrefixLength } from "@shared/notes/names";
import { isUnder } from "@shared/foundation/path";
import { cx } from "@/foundation/ui/lib/cx";
import { Chevron } from "@/foundation/ui/kit/Chevron";
import { FileIcon } from "@/foundation/ui/code/FileIcon";
import type { TreeNode as RowNode } from "@/foundation/ui/kit/list/tree";
import type { TreeNode } from "@/foundation/ui/kit/list/treeModel";
import { TreeView, type TreeRenaming } from "@/foundation/ui/kit/list/TreeView";
import { useTree } from "@/foundation/ui/kit/list/useTree";
import { pathLabel } from "@/foundation/ui/pathNames";
import { TaskStateBadge } from "@/features/chat/ui";
import { useDraggedNotes, useNoteRowDrag } from "./noteDrag";
import { noteTitle } from "@/features/notes/ui/notePaths";
import type { NoteDragData, NoteSectionRef } from "./noteMoveModel";
import { noteIconName, type FixedReasonOf } from "./noteRowModel";
import type { NoteRowMark } from "@/features/notes/ui/noteAddons";
import type { NoteTaskBadge } from "@/features/notes/ui/noteTasks";
import { rowMarksOf } from "./rowMarkModel";
import type { RowRename } from "./rowRename";

/** 押した・Space の修飾キー（⌘ / Shift ＋クリックで選ぶ） */
type Modifiers = Pick<MouseEvent, "metaKey" | "ctrlKey" | "shiftKey">;
const NO_MODIFIERS: Modifiers = { metaKey: false, ctrlKey: false, shiftKey: false };

interface Props {
  /** 木の欄（プロジェクトと置き場。ドラッグで運ぶものに添え、ほかの欄へ落とされたら欄の間で動かす） */
  section: NoteSectionRef;
  nodes: TreeNode[];
  open: ReadonlySet<string>;
  /** フォルダを開く・閉じる（← →） */
  onToggle: (path: string) => void;
  /** 閉じたフォルダを開く（ドラッグを重ねて待ったとき） */
  onExpand: (path: string) => void;
  /** 選んでいる行か（背景の色。⌘ / Shift ＋クリックで選んだいくつかの行も） */
  isSelected: (path: string) => boolean;
  /** 行を押した・Space（修飾キーを見て、選ぶ・開く・開閉するかは欄（NoteSection）が決める） */
  onRowClick: (node: TreeNode, e: Modifiers) => void;
  /** 行の右クリック（行のメニュー） */
  onMenu: (e: MouseEvent, node: TreeNode) => void;
  /** ノート・フォルダ（まとめて運んだらいくつも。ほかの欄からのこともある）を、この木のフォルダ（"" は直下）へ落とした */
  onDropInto: (drag: NoteDragData, folder: string) => void;
  /** Finder のファイル・フォルダを、この木のフォルダ（"" は直下）へ落とした（copy: ⌥ を押していた） */
  onImport: (files: File[], folder: string, copy: boolean) => void;
  /** その行をつかんだときに運ぶもの（選んだ行をつかめば、選んだものすべて） */
  dragPaths: (node: TreeNode) => string[];
  /** 守るフォルダの理由（行に鍵の印を出し、つかめなくする） */
  fixedOf: FixedReasonOf;
  /** ドラッグを重ねている落とす先のフォルダ（"" は直下。null は重ねていない）。一覧の空いている所でも付くので、欄（NoteSection）が持つ */
  dropTarget: string | null;
  onDropTarget: (folder: string | null) => void;
  /** 名前を変えている行 */
  renaming: RowRename | null;
  /** 行の右に出すタスクの状態のバッジ（tasks の noteTaskSources。出さなければ null） */
  badgeOf: (path: string) => NoteTaskBadge | null;
  /** 行の右に出す印（会議の録音中など。noteAddons の useRowMarks。フォルダを閉じていれば、見えている親の行に出す） */
  marks: readonly NoteRowMark[];
  /** 行で名前を変え始める（ダブルクリック・Enter） */
  onStartRename: (node: TreeNode) => void;
  /** 書いた名前に変える（Enter・ピントを外す） */
  onRename: (node: TreeNode, name: string) => void;
  /** 名前を変えるのをやめた（Esc・名前を変えずに決めた） */
  onRenameEnd: () => void;
}

interface NoteRow extends RowNode<string> {
  note: TreeNode;
  children?: NoteRow[];
}

/** 行のクラス: 隠しファイルは薄く、ドラッグを重ねている落とす先のフォルダ（欄の根 "" のときは欄ごと示すので行には付けない）とその中を染める */
function rowClass(key: string, ignored: boolean, dropTarget: string | null): string | undefined {
  const drop = !dropTarget ? undefined : key === dropTarget ? "drop-target" : isUnder(key, dropTarget) ? "drop-inside" : undefined;
  return cx(ignored && "ignored", drop) || undefined;
}

const rowsOf = (nodes: readonly TreeNode[], byPath: Map<string, TreeNode>): NoteRow[] =>
  nodes.map((note) => {
    byPath.set(note.path, note);
    return { key: note.path, note, children: note.dir ? rowsOf(note.children, byPath) : undefined };
  });

/**
 * ノートのフォルダの木（土台の TreeView の上。開いているフォルダの中だけ描く）。行をドラッグしてフォルダへ落とすと動かす
 * （ファイルの行に落とすと、そのファイルのあるフォルダへ。閉じたフォルダに重ねて待つと開く。落とす先のフォルダは行と中身を染める。Finder のファイルも同じ）。右クリックで行のメニュー。
 * 押す・Space で開く / 開閉、↑↓←→ で行を移る・開閉する。ダブルクリック・Enter（と右クリックの「名前を変更」・新しく作ったとき）で、
 * 行の名前の所がそのまま入力欄になる（ノートは拡張子を除いた部分を書く）。アイコンはファイルの種類ごと（noteIconName）。
 * 隠しファイル・隠しフォルダ（ignored）は薄く描き、名前を変えず・運べず（Enter は開く）、隠しフォルダは中を読まないので開かない。
 * 守るフォルダ（fixedOf）には鍵の印を出し、名前を変えず・運べない。
 * 行の右にはタスクの状態のバッジ（badgeOf。タスクのフォルダ・完了・取消にしたタスク候補）と、会議の録音中などの印（marks）を添える（名前を変えている間は外す）
 */
export function NoteTree({ section, nodes, open, onToggle, onExpand, isSelected, onRowClick, onMenu, onDropInto, onImport, dragPaths, fixedOf, dropTarget, onDropTarget, renaming, badgeOf, marks, onStartRename, onRename, onRenameEnd }: Props) {
  const byPath = new Map<string, TreeNode>();
  const roots = rowsOf(nodes, byPath);
  const rowMarks = rowMarksOf(marks, (path) => open.has(path));
  // 行のドラッグ（落とす先の印・閉じたフォルダに重ねて待つと開く。入力欄の上の「ノート」の木と共通）
  const { rowProps: dragProps } = useNoteRowDrag({ section, isOpen: (path) => open.has(path), onExpand, onDropInto, onDropTarget, onImport, dragPaths, fixedOf });
  const dragged = useDraggedNotes(section);
  const tree = useTree<string, NoteRow>({
    roots,
    open: { isOpen: (path) => open.has(path), set: (path, next) => !byPath.get(path)?.ignored && open.has(path) !== next && onToggle(path) },
    selection: { has: isSelected },
    onActivate: (path, e) => {
      const node = byPath.get(path);
      if (node) onRowClick(node, e);
    },
    onRename: (path) => {
      const node = byPath.get(path);
      if (!node) return;
      if (node.ignored) onRowClick(node, NO_MODIFIERS);
      else onStartRename(node);
    },
    label: "ノート",
  });
  const renamingNode = renaming ? byPath.get(renaming.path) : undefined;
  const initial = renaming && renamingNode ? (renaming.initial ?? (renamingNode.dir ? renamingNode.name : noteTitle(renamingNode.path))) : "";
  const treeRenaming: TreeRenaming<string> | null =
    renaming && renamingNode
      ? {
          key: renaming.path,
          round: renaming.round,
          initial,
          // 頭の日付（「2026-11-09 」）は残し、後ろだけを選ぶ（すぐ書けば日付付きの名前になる）。ノートの拡張子は欄の右に添えて、書き換えさせない
          selectFrom: renamingNode.dir ? 0 : noteDatePrefixLength(initial),
          suffix: renamingNode.dir ? undefined : (noteExtensionOf(renamingNode.path) ?? undefined),
          maxLength: 200,
          submit: (name) => onRename(renamingNode, name),
          cancel: onRenameEnd,
        }
      : null;
  return (
    <TreeView<string, NoteRow>
      tree={tree}
      className="note-tree"
      renaming={treeRenaming}
      rowProps={({ key, node: { note } }) => ({
        ...dragProps(note),
        title: note.ignored && note.dir ? `${key}\n隠しフォルダの中は表示しません（Finder で表示して見てください）` : key,
        className: rowClass(key, note.ignored, dropTarget),
        "data-drag-source": dragged.includes(key) ? "" : undefined,
        onDoubleClick: note.ignored ? undefined : () => onStartRename(note),
        onContextMenu: (e) => {
          e.stopPropagation();
          onMenu(e, note);
        },
      })}
      renderRow={(row, { nameField }) => {
        const badge = nameField ? null : badgeOf(row.key);
        const mark = nameField ? undefined : rowMarks.get(row.key);
        const fixed = fixedOf(row.key);
        return (
          <>
            <span className="tree-chevron">{row.hasChildren && <Chevron open={row.open} />}</span>
            <FileIcon name={row.node.note.dir ? row.node.note.name : noteIconName(row.node.note.name)} dir={row.node.note.dir} open={row.open || row.key === dropTarget} />
            {nameField ?? <span className="tree-name">{pathLabel(row.key, section.area)}</span>}
            {fixed !== null && (
              <span className="note-row-lock" role="img" aria-label={fixed} data-tip={fixed}>
                <Lock size={11} aria-hidden />
              </span>
            )}
            {mark && (
              <span className="note-row-mark" data-kind={mark.kind} role="img" aria-label={mark.label} data-tip={mark.label}>
                {mark.kind === "busy" && <span className="spinner" />}
              </span>
            )}
            {badge && (
              <span className="note-row-badge">
                <TaskStateBadge state={badge.state} label={badge.label} />
              </span>
            )}
          </>
        );
      }}
    />
  );
}
