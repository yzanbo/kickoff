// ツールパネルとツールバーを置く辺（設定 toolPanelPosition。全体で 1 つ）から決まる並べ方
import { TOOL_PANEL_POSITION_LABELS, type ToolPanelPosition } from "@/features/projects/ui/toolPanelPositions";

/** 縦 1 列の画面の境目（layout.css・ToolBar.css の @media (max-width: 720px) と同じ） */
export const NARROW_LAYOUT_QUERY = "(max-width: 720px)";

/**
 * いま出す位置: 窓が狭い（縦 1 列）ときは、左右に置いていても下に出す（横の幅を取らないため。設定は変えず、幅が戻れば元の左右に戻す）。
 * 上下はそのまま。別ウィンドウは狭くても移さない（チャットがなく、左右のツールバーは幅を少ししか取らない）ので narrow に false を渡す
 */
export function shownToolPanelPosition(position: ToolPanelPosition, narrow: boolean): ToolPanelPosition {
  return narrow && isSidePosition(position) ? "bottom" : position;
}

/** 左右に置くか（ツールバーは縦に並べ、ツールパネルは幅を変える） */
export function isSidePosition(position: ToolPanelPosition): boolean {
  return position === "left" || position === "right";
}

/** ツールパネルの大きさを変える向き（左右は幅 = x、上下は高さ = y） */
export function toolPanelAxis(position: ToolPanelPosition): "x" | "y" {
  return isSidePosition(position) ? "x" : "y";
}

/** ツールバーのアイコンが並ぶ向き（左右に置けば縦 = y、上下に置けば横 = x。ツールパネルの大きさを変える向きとは逆） */
export function toolBarFlow(position: ToolPanelPosition): "x" | "y" {
  return isSidePosition(position) ? "y" : "x";
}

/**
 * ツールパネルの大きさを変えるつまみが、欄のどちらの端か（チャットパネルとの境目。useDragSize の edge）:
 * 右・下に置けば左・上の端（start）、左・上に置けば右・下の端（end）
 */
export function toolPanelResizeEdge(position: ToolPanelPosition): "start" | "end" {
  return position === "right" || position === "bottom" ? "start" : "end";
}

/** メニューの位置の項目に添える文（選んだ位置を狭いので下に出しているときだけ。✓ は選んだ位置のまま） */
export function toolPanelPositionNote(position: ToolPanelPosition, selected: ToolPanelPosition, shown: ToolPanelPosition): string | null {
  return position === selected && shown !== selected ? `狭いので${TOOL_PANEL_POSITION_LABELS[shown]}に表示中` : null;
}
