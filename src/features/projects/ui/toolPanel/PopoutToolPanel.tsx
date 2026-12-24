import "./PopoutToolPanel.css";
import { useEffect, useEffectEvent, useState } from "react";
import { popoutKey } from "@/foundation/ui/navigation/popout";
import { closeWhenDocked } from "@/foundation/ui/navigation/popoutDock";
import { RouteContext, routeProjectId } from "@/foundation/ui/navigation/router";
import { askMainWindow } from "@/foundation/ui/navigation/mainWindow";
import { onWindowMessage, postWindowMessage } from "@/foundation/ui/navigation/windowBus";
import { useProjects } from "@/features/projects/ui/stores/projects";
import { adoptSidePanels, allPanels, browserTab, isSidePanel, openTab, ownSidePanelsOnly, panelKey, setPanelOpen } from "@/features/panel/ui";
import { ToolPanelBody } from "./ToolPanel";
import { ToolBar } from "./ToolBar";
import { useToolPanelPosition } from "./useToolPanel";
import { useFallbackProject } from "@/features/projects/ui/currentProject";
import { useMainWindowRoute } from "@/foundation/ui/navigation/useMainWindowRoute";
import { useDeclareWindowPlace } from "@/foundation/ui/navigation/windowPlace";
import { useToolPanelWorktree } from "./useToolPanelWorktree";
import { onCloseRequested } from "@/foundation/ui/lib/desktopApp";

/**
 * ツールパネルとその画面の別ウィンドウの所を宣言する（⌘K が探すプロジェクトと作業場所。描くのは何もない）。作業場所は、このウィンドウのツールパネルが
 * 見ているもの（メインのウィンドウの画面に付いていくので、RouteContext の中に置く）。follows でない画面（作業場所に付かない画面だけの別ウィンドウ）は省く
 * （⌘K はツールパネルを描くウィンドウに聞く）。toolBar はツールバーを持つ（ツールパネルの別ウィンドウ）
 */
export function DeclareToolPanelPlace({ projectId, follows, toolBar = false }: { projectId: number; follows: boolean; toolBar?: boolean }) {
  const [worktree] = useToolPanelWorktree(projectId);
  useDeclareWindowPlace({ projectId, ...(follows ? { worktree: worktree ?? null } : {}), ...(toolBar ? { toolBar } : {}) });
  return null;
}

/** メインのウィンドウがツールパネルの状態を渡してくるのを待つ上限（過ぎたら空のまま描く） */
const ADOPT_WAIT_MS = 3000;

/** このウィンドウがツールパネルの状態を持っているか（受け取ったか。メインのウィンドウが読み込み直したら、渡し直さずにこのウィンドウのものを使ってもらう） */
let holding = false;

/**
 * ツールパネルをメインのウィンドウに戻して、このウィンドウを閉じる（open: メインのウィンドウのツールパネルを開くか。「ツールパネルに戻す」は開き、✕ は閉じたまま）。
 * メインのウィンドウがシェルの持ち主になってから閉じる（先に閉じると、このウィンドウが持つシェルが止まる）
 */
export function returnToolPanelWindow(open: boolean) {
  // 送るたびに集める（閉じていたメインのウィンドウを開いている数秒の間に、このウィンドウで開いたタブ・ターミナルも戻すように）
  const panels = () => [...allPanels()].filter(([key]) => isSidePanel(key));
  const key = popoutKey({ kind: "side" });
  if (!open) {
    // ✕ は、メインのウィンドウが閉じていれば開き直さない（開いていれば受け取る）
    closeWhenDocked(key, null);
    holding = false;
    postWindowMessage("returnSidePanels", { panels: panels(), open });
    return;
  }
  const taken = askMainWindow("returnSidePanels", () => ({ panels: panels(), open }));
  closeWhenDocked(key, taken);
  // 受け取られるまではこのウィンドウが持つ（閉じていたメインのウィンドウが開いたときに、保存の古い写しをこちらに渡して、いまのタブを消さないように）
  void taken.then((ok) => {
    if (ok) holding = false;
  });
}

/**
 * ツールパネルの別ウィンドウの中身（メインのウィンドウのツールパネルと同じ ToolPanelBody と、ツールバーを、ウィンドウいっぱいに）。
 * ツールバーはメインのウィンドウと同じ辺（設定した位置。狭くても下へは移さない）に置く。
 * 開くとメインのウィンドウがツールパネルの状態（すべてのプロジェクトのタブ）をこのウィンドウに渡し、メインのウィンドウはツールパネルを描かない（panelHandOff.ts）。
 * 出すのはメインのウィンドウで開いているプロジェクトの欄（全プロジェクトの画面ならサイドバーで選んでいるもので、チャットは出さない）。
 * ✕ で閉じるとツールパネルをメインのウィンドウに戻す（閉じたまま。メインプロセスが閉じるのを止めて知らせる）
 */
export function PopoutToolPanel() {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    // 受け取るまでは、このウィンドウの下書きの保存でほかの欄を書き換えない
    ownSidePanelsOnly();
    // 届かなければ、空のまま描く（あとから届いたら受け取る）
    const timer = setTimeout(() => setReady(true), ADOPT_WAIT_MS);
    // メインのウィンドウから頼まれたブラウザのタブ（このウィンドウがツールパネルを持っている間）
    const offBrowser = onWindowMessage("sideOpenBrowser", (m) => {
      if (isSidePanel(m.panel)) openTab(m.panel, browserTab(m.url));
    });
    const offPanels = onWindowMessage("sidePanels", (m) => {
      // 受け取るのは 1 回だけ（同じ知らせが重ねて届いても、受け取ったあとのタブを消さない）
      if (holding) return;
      clearTimeout(timer);
      holding = true;
      adoptSidePanels(m.panels);
      setReady(true);
    });
    return () => {
      clearTimeout(timer);
      offBrowser();
      offPanels();
    };
  }, []);
  const route = useMainWindowRoute((open) => postWindowMessage("sideWindow", { open, holding }));
  // ✕・⌘W（メインプロセスが閉じるのを止めて知らせる）: ツールパネルをメインのウィンドウに戻してから閉じる
  const closeRequested = useEffectEvent(() => returnToolPanelWindow(false));
  useEffect(() => onCloseRequested(() => closeRequested()), []);
  const { missing } = useProjects();
  const { shown: position } = useToolPanelPosition({ inWindow: true });
  const fallbackProject = useFallbackProject();
  const routeProject = routeProjectId(route);
  const projectId = routeProject !== null && !missing(routeProject) ? routeProject : fallbackProject;
  // このウィンドウでは欄をいつも開いておく（閉じるボタン・右上の開閉はない）
  useEffect(() => {
    if (ready && projectId !== undefined) setPanelOpen(panelKey("side", projectId), true);
  }, [ready, projectId]);
  if (!ready) return <div className="popout-body page muted">読み込み中…</div>;
  if (projectId === undefined) return <div className="popout-body page muted">プロジェクトがありません</div>;
  return (
    <RouteContext.Provider value={route}>
      <DeclareToolPanelPlace projectId={projectId} follows toolBar />
      <div className="popout-body popout-tool-panel" data-position={position}>
        <div className="popout-tool-panel-body">
          <ToolPanelBody projectId={projectId} />
        </div>
        <ToolBar projectId={projectId} position={position} open inWindow />
      </div>
    </RouteContext.Provider>
  );
}
