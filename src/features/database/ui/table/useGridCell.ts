// 結果の表（DataGrid）で選んでいるセルと、書き直し中の欄。表を置く側が持ち、行を足したときの選びと行の詳細にも使う
import { useState, type Dispatch, type SetStateAction } from "react";
import type { DbColumnInfo } from "@shared/database/types";

export interface GridCell {
  row: number;
  col: number;
}

interface GridCellEdit extends GridCell {
  text: string;
  /** 書き直しを始めたときの文（変えていなければ、決めても何もしない） */
  initial: string;
}

export interface GridCellState {
  /** 選んでいるセル（なければ null） */
  picked: GridCell | null;
  setPicked: Dispatch<SetStateAction<GridCell | null>>;
  /** 書き直し中の欄（なければ null） */
  editing: GridCellEdit | null;
  setEditing: Dispatch<SetStateAction<GridCellEdit | null>>;
}

/**
 * columns は、届いた結果の列の配列そのもの（描くたびに作り直した配列を渡すと、描き直しが止まらない）。変わったら別の結果なので、
 * 選んだセルも欄も外す（書き直しで行だけが作り直されたなら、列は同じ配列なので残る）。rowCount は出している行の数（足した行も数える）
 */
export function useGridCell(columns: readonly DbColumnInfo[] | undefined, rowCount: number): GridCellState {
  const [picked, setPicked] = useState<GridCell | null>(null);
  const [editing, setEditing] = useState<GridCellEdit | null>(null);
  const [cellFor, setCellFor] = useState(columns);
  if (cellFor !== columns) {
    setCellFor(columns);
    setPicked(null);
    setEditing(null);
  }
  return { picked: picked && picked.row < rowCount ? picked : null, setPicked, editing, setEditing };
}
