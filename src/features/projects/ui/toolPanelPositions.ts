/**
 * ツールパネルとツールバーを、チャットパネルのどの辺に置くか（設定 toolPanelPosition の値。並びはメニューの順 = 上・下・左・右）。
 * 保存の宣言（storage.ts）が読むので、ここは何も読まない。並べ方は toolPanel/toolPanelLayoutModel.ts
 */
export const TOOL_PANEL_POSITIONS = ["top", "bottom", "left", "right"] as const;
export type ToolPanelPosition = (typeof TOOL_PANEL_POSITIONS)[number];

export const TOOL_PANEL_POSITION_LABELS: Record<ToolPanelPosition, string> = { top: "上", bottom: "下", left: "左", right: "右" };
