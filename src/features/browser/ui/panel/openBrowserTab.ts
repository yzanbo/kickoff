// 埋め込みブラウザのタブを開く関数（ブラウザはツールパネル（欄の名前は side）だけに置く）。
// ツールパネルを別ウィンドウへ移しているときは、そのウィンドウに頼む（このウィンドウには欄の状態がないため）
import { postWindowMessage } from "@/foundation/ui/navigation/windowBus";
import { writeSetting } from "@/foundation/ui/storage";
import { projectsSettings } from "@/features/projects/ui";
import { browserTab, isSidePanel, openTab, panelKey, projectOfPanel, sidePanelsHandedOut } from "@/features/panel/ui";

/** その欄にブラウザのタブを開く（ツールパネルを別ウィンドウへ移していれば、そのウィンドウで） */
export function openBrowserTab(panel: string, url: string): void {
  showSideBrowser(panel);
  if (isSidePanel(panel) && sidePanelsHandedOut()) return postWindowMessage("sideOpenBrowser", { panel, url });
  openTab(panel, browserTab(url));
}

/** そのプロジェクトのツールパネルにブラウザのタブを開く（ターミナルの ⌘ クリック・ポート・Docker・ワークツリーの「ブラウザで開く」） */
export const openSideBrowser = (projectId: number, url: string): void => openBrowserTab(panelKey("side", projectId), url);

/** ツールパネルの中身をブラウザにする（ほかの中身を見ていても、開いたブラウザのタブが見えるように） */
export function showSideBrowser(panel: string): void {
  const projectId = isSidePanel(panel) ? projectOfPanel(panel) : null;
  if (projectId !== null) writeSetting(projectsSettings.sideView(projectId), "browser");
}
