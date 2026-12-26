import "./NoteFoundList.css";
import type { MouseEvent } from "react";
import { baseName } from "@shared/foundation/path";
import type { NoteArea } from "@shared/notes/areas";
import { shownPath } from "@shared/foundation/pathNames";
import { isHiddenNotePath } from "@shared/notes/fileKinds";
import type { NoteEntry } from "@shared/notes/types";
import { cx } from "@/foundation/ui/lib/cx";
import { FileIcon } from "@/foundation/ui/code/FileIcon";
import type { TreeNode } from "@/foundation/ui/kit/list/treeModel";
import { pathNaming, pathTitle } from "@/foundation/ui/pathNames";
import { parentOf } from "@/features/notes/ui/notePaths";
import { noteIconName } from "./noteRowModel";

interface Props {
  area: NoteArea;
  found: readonly NoteEntry[];
  isSelected: (path: string) => boolean;
  /** 行を押した（修飾キーを見て、選ぶか開くかは一覧（NoteTab）が決める） */
  onRowClick: (path: string, e: MouseEvent) => void;
  onMenu: (e: MouseEvent, node: TreeNode) => void;
}

/** ノートのタブで名前で探したときの、合うノートの平らな一覧（新しく変えた順。名前の右に入っているフォルダ）。木と同じく ⌘ / Shift ＋クリックでいくつも選べる（隠しファイルは木と同じく薄く） */
export function NoteFoundList({ area, found, isSelected, onRowClick, onMenu }: Props) {
  return (
    <ul className="note-found" role="listbox" aria-label="見つかったノート">
      {found.map((e) => (
        <li key={e.path}>
          <button
            role="option"
            title={e.path}
            aria-selected={isSelected(e.path)}
            className={cx("list-item tree-row tree-indent", isSelected(e.path) && "selected", isHiddenNotePath(e.path) && "ignored")}
            onClick={(ev) => onRowClick(e.path, ev)}
            onContextMenu={(ev) => onMenu(ev, { name: baseName(e.path), path: e.path, dir: false, ignored: isHiddenNotePath(e.path), children: [] })}
          >
            <FileIcon name={noteIconName(baseName(e.path))} dir={false} />
            <span className="tree-name">{pathTitle(e.path, area)}</span>
            {parentOf(e.path) && <span className="note-found-folder">{shownPath(parentOf(e.path), pathNaming, area)}</span>}
          </button>
        </li>
      ))}
    </ul>
  );
}
