// ツールパネルで見ている中身（ツールバーで切り替える）。
// 値はプロジェクトごとに localStorage に覚えるので、ツールパネルを別ウィンドウへ移していても、メインのウィンドウのツールバーから切り替えられる
import { readSetting, writeSetting } from "@/foundation/ui/storage";
import { useSetting } from "@/foundation/ui/hooks/useSetting";
import { storage } from "@/features/projects/ui/storage";
import { panelKey, panelStateOf, setPanelOpen, sidePanelsHandedOut } from "@/features/panel/ui";
import { availableProjectViews } from "@/features/projects/ui/projectViews";
import { isCommonProjectId, useIsCommonProject } from "@/features/projects/ui/currentProject";
import { openToolPanelWindow } from "./useToolPanel";

/** ツールパネルの中身（画面の表 projectViews のうちツールパネルに置ける画面の名前。初めはブラウザ） */
export type ToolView = string;
const TOOL_VIEW_INITIAL = "browser";

/** 覚えた値を中身にする（ツールパネルに置けない・この Mac のアプリの外や共通で出せない画面・空はブラウザ。common: 共通のツールパネルか） */
export const toolViewOf = (stored: string, common: boolean): ToolView =>
  availableProjectViews("toolPanel", common).some((v) => v.id === stored) ? stored : TOOL_VIEW_INITIAL;

/** ツールパネルでいま見ている中身 */
export function useToolView(projectId: number): ToolView {
  const [stored] = useSetting(storage.settings.sideView(projectId));
  return toolViewOf(stored, useIsCommonProject(projectId));
}

/**
 * ツールパネルをその中身で見せる（閉じていれば開く。別ウィンドウへ移している・toWindow なら、そのウィンドウを開いて（あれば中身を切り替えて）前に出す）。
 * 中身の値は別ウィンドウと共有しているので、書けばそのウィンドウも切り替わる。toWindow: 別ウィンドウで見せる（右上のボタンの既定の動きが別ウィンドウのときのツールバー）。
 * ツールパネルの別ウィンドウで見せたかを返す（呼んだ側が、頼みを送る先・前に出すウィンドウを決める）
 */
export function showToolView(projectId: number, view: ToolView, { toWindow = false }: { toWindow?: boolean } = {}): boolean {
  writeSetting(storage.settings.sideView(projectId), view);
  // 開く前に 1 回だけ決めて返す（開いたあとは、移し終えるまで移したことにならないので読み直さない）
  const inWindow = toWindow || sidePanelsHandedOut();
  if (inWindow) openToolPanelWindow();
  else setPanelOpen(panelKey("side", projectId), true);
  return inWindow;
}

/** ツールパネルがいま見せている中身（開いている・別ウィンドウへ移しているときだけ。閉じていれば null。AI の get_user_view） */
export function shownToolView(projectId: number): ToolView | null {
  if (!sidePanelsHandedOut() && !panelStateOf(panelKey("side", projectId)).open) return null;
  return toolViewOf(readSetting(storage.settings.sideView(projectId)), isCommonProjectId(projectId));
}
