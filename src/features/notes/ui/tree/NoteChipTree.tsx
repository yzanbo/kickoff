import type { CSSProperties } from "react";
import { cx } from "@/foundation/ui/lib/cx";
import { IconButton } from "@/foundation/ui/kit/IconButton";
import { AddToChat } from "@/foundation/ui/kit/icons";
import { Chevron } from "@/foundation/ui/kit/Chevron";
import { Collapse } from "@/foundation/ui/kit/Collapse";
import { opensItem } from "@/foundation/ui/kit/list/itemKeyActions";
import { FileIcon } from "@/foundation/ui/code/FileIcon";
import type { TreeNode } from "@/foundation/ui/kit/list/treeModel";
import { pathLabel } from "@/foundation/ui/pathNames";
import { OpenPlaceButtons, type OpenPlace } from "@/features/chat/ui";
import { useDraggedNotes, useNoteRowDrag } from "./noteDrag";
import type { NoteDragData, NoteSectionRef } from "./noteMoveModel";
import type { FixedReasonOf } from "./noteRowModel";

interface Props {
  /** 木の欄（プロジェクト。共通のノートなら見えないプロジェクト） */
  projectId: number;
  nodes: TreeNode[];
  /** 開いているフォルダ（ノートのタブと同じ覚え方） */
  open: ReadonlySet<string>;
  onToggle: (path: string) => void;
  /** 閉じたフォルダを開く（ドラッグを重ねて待ったとき） */
  onExpand: (path: string) => void;
  /** ノート・フォルダ（ほかの欄からのこともある）を、この木のフォルダ（"" は直下）へ落とした */
  onDropInto: (drag: NoteDragData, folder: string) => void;
  /** 守るフォルダの理由（守るフォルダはつかめない） */
  fixedOf: FixedReasonOf;
  /** ドラッグを重ねている落とす先のフォルダ（"" は直下。null は重ねていない）。木の階層をまたいで 1 つなので、NoteChipSection が持つ */
  dropTarget: string | null;
  onDropTarget: (folder: string | null) => void;
  /** ノートを開く（place を省けば設定の開き方） */
  onOpen: (path: string, place?: "side" | "window") => void;
  /** ノートを開かずに、このチャットの入力欄に追加する（押した時点の写しのチップ） */
  onAttach: (path: string) => void;
  /** 行の右の「右で開く」「新規ウィンドウで開く」 */
  places: readonly OpenPlace[];
  depth?: number;
}

/**
 * 入力欄の上の「ノート」の一覧の木（ノートのタブと同じフォルダの並び。開いているフォルダの中だけ描き、開閉は高さをなめらかに変える `Collapse`）。
 * フォルダの行は押すと開閉し、ノートの行は押す・開くキー・名前を変えるキー（ここでは名前を変えないので、名前を変えられない一覧の物と同じく開く。itemKeys.open・itemKeys.rename）で開く。
 * ノートの行の右に「このチャットに追加」と開く場所のボタン。
 * 行をドラッグしてフォルダへ落とすと動かす（ノートのタブの木と同じ `useNoteRowDrag`。落とす先のフォルダは行と中身をまとめて囲む）
 */
export function NoteChipTree(props: Props) {
  const { projectId, nodes, open, onToggle, onExpand, onDropInto, fixedOf, dropTarget, onDropTarget, onOpen, onAttach, places, depth = 0 } = props;
  const section: NoteSectionRef = { projectId, area: "notes" };
  const { rowProps } = useNoteRowDrag({ section, isOpen: (path) => open.has(path), onExpand, onDropInto, onDropTarget, fixedOf });
  const dragged = useDraggedNotes(section);
  return (
    <ul className="note-chip-tree" role={depth === 0 ? "tree" : "group"}>
      {nodes.map((node) => {
        const style = { "--depth": depth } as CSSProperties;
        if (node.dir) {
          const isOpen = open.has(node.path);
          const isDropTarget = dropTarget === node.path;
          return (
            <li key={node.path} role="treeitem" aria-expanded={isOpen} className={cx("note-chip-item", isDropTarget && "drop-target")}>
              <button
                type="button"
                className="note-chip-row tree-indent note-chip-dir"
                data-drag-source={dragged.includes(node.path) ? "" : undefined}
                style={style}
                title={node.path}
                onClick={() => onToggle(node.path)}
                {...rowProps(node)}
              >
                <Chevron open={isOpen} />
                <FileIcon name={node.name} dir open={isOpen || isDropTarget} />
                <span className="note-chip-title">{pathLabel(node.path)}</span>
              </button>
              {/* 開閉で高さをなめらかに変える（ノートのタブの木と同じ動き） */}
              <Collapse open={isOpen}>
                <NoteChipTree {...props} nodes={node.children} depth={depth + 1} />
              </Collapse>
            </li>
          );
        }
        return (
          <li key={node.path} role="treeitem" className="note-chip-item">
            <div
              role="button"
              tabIndex={0}
              className="note-chip-row tree-indent"
              data-drag-source={dragged.includes(node.path) ? "" : undefined}
              style={style}
              title={node.path}
              onClick={() => onOpen(node.path)}
              // 行の中のボタン（このチャットに追加・開く場所）で押したキーは、そのボタンのもの（行のノートは開かない）。Space で下へ流れないようにする
              onKeyDown={(k) => {
                if (k.target !== k.currentTarget || !opensItem(k)) return;
                k.preventDefault();
                onOpen(node.path);
              }}
              {...rowProps(node)}
            >
              {/* フォルダの行の開閉の矢印の分だけ空けて、名前の頭をそろえる */}
              <span className="note-chip-indent" aria-hidden />
              <FileIcon name={node.name} />
              <span className="note-chip-title">{pathLabel(node.path)}</span>
              <IconButton
                type="button"
                icon={AddToChat}
                iconSize={13}
                label="このチャットに追加"
                title="ノートを開かずに、押した時点の中身をこのチャットの入力欄にチップで足します"
                className="open-place-button note-chip-attach"
                onClick={(ev) => {
                  ev.stopPropagation();
                  onAttach(node.path);
                }}
              />
              <OpenPlaceButtons places={places} onOpen={(place) => onOpen(node.path, place === "window" ? "window" : "side")} />
            </div>
          </li>
        );
      })}
    </ul>
  );
}
