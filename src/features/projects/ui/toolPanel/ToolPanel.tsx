import "./ToolPanel.css";
import { useMemo, type CSSProperties } from "react";
import { cx } from "@/foundation/ui/lib/cx";
import { PageVisible } from "@/foundation/ui/hooks/pageVisible";
import { fieldScopeProps } from "@/foundation/ui/lib/fieldMemory";
import { IconButton } from "@/foundation/ui/kit/IconButton";
import type { PanelFrame } from "@/features/panel/ui";
import { isCommonProject } from "@shared/projects/kinds";
import { availableProjectViews } from "@/features/projects/ui/projectViews";
import { useProjects } from "@/features/projects/ui/stores/projects";
import type { ToolPanelController } from "./useToolPanel";
import { ToolViewBody, ToolViewContent } from "./ToolViewBody";
import { useToolView } from "./toolView";
import { dropOtherToolViewRequests } from "./toolViewOpenRequests";
import { writeSetting } from "@/foundation/ui/storage";
import { storage } from "@/features/projects/ui/storage";
import { projectViewSurface, useLeaveGuard } from "@/features/projects/ui/viewLeave";
import { toolPanelAxis } from "./toolPanelLayoutModel";
import { TOGGLE_ICONS } from "./ToolPanelIcons";
import { TOGGLE_TOOL_PANEL_COMMAND_ID } from "./toolViewKeys";
import { useOpenedHere } from "@/features/palette/ui";
import { viewRecentRef } from "@/features/projects/ui/recentRefs";

/** ツールパネルの選んだ文をチャットへ足す範囲（閉じている間の inert 要素と、チャットの会話や右の欄に出ないように） */
export const TOOL_PANEL_SCOPE_SELECTOR = "[data-tool-panel-scope]:not([inert])";

/**
 * ツールパネル。チャットパネルの設定した辺（panel.shown）に置き、ブラウザのタブはチャットタブと同じタブ（Panel）で、＋からブラウザを開ける。
 * チャットパネルとの境目のつまみで大きさ（左右は幅・上下は高さ）を変える。閉じても要素は残し（大きさ 0）、開いていたページ・書きかけをなくさない。
 * 置く辺を変えても同じ要素のまま、画面の格子（mainColumn.css の .main-column）の場所だけを変える（作り直すとブラウザのページ・書きかけが消えるため）
 */
export function ToolPanel({ panel }: { panel: ToolPanelController }) {
  const { size: { paneRef: sizePaneRef, ...size }, projectId, maximized, setMaximized, shown, close } = panel;
  const axis = toolPanelAxis(shown);
  const frame = useMemo<PanelFrame>(() => ({
    maximize: { on: maximized, toggle: () => setMaximized(!maximized) },
    closeButton: <IconButton type="button" icon={TOGGLE_ICONS[shown].close} iconSize={15} label="ツールパネルを閉じる" command={TOGGLE_TOOL_PANEL_COMMAND_ID} onClick={close} />,
  }), [maximized, setMaximized, shown, close]);
  if (projectId === undefined) return null;
  return (
    <aside
      ref={sizePaneRef}
      className={cx("tool-panel slide-pane", panel.open && "open", maximized && "maximized", size.resizing && "resizing")}
      data-tool-panel-scope=""
      data-axis={axis}
      data-position={shown}
      // 開閉は大きさの動きで見せる（中身は開いたときの大きさのまま。動いている間に中身の並びが崩れないように）
      style={{ "--tool-panel-size": `${size.size}px` } as CSSProperties}
      inert={!panel.open}
      aria-hidden={!panel.open}
      aria-label="ツールパネル"
    >
      <div className={cx(axis === "x" ? "pane-resizer" : "pane-resizer-y", "tool-panel-resizer")} aria-label={axis === "x" ? "ツールパネルの幅を変える" : "ツールパネルの高さを変える"} {...size.handle} />
      {/* 書く欄の画面の境目（ツールパネルの外を押して離れたら、戻ったときに欄のピントとキャレットを戻す。useFieldMemory） */}
      <div className="tool-panel-inner slide-pane-inner" {...fieldScopeProps}>
        {/* 左右に置いたときの上の行は、信号機ボタン・右上のレイアウトの開閉と同じ行のウィンドウのドラッグ領域。タブの列はその下の行（上下では出さない） */}
        <div className="panel-window-titlebar" aria-hidden />
        {/* 中身はチャットの囲いと同じ囲いに入れる（ツールバーと右上の開閉はウィンドウの枠の側なので外） */}
        <div className="tool-panel-card">
          <PageVisible visible={panel.open}>
            <ToolPanelBody projectId={projectId} frame={frame} visible={panel.open} />
          </PageVisible>
        </div>
      </div>
    </aside>
  );
}

/**
 * ツールパネルの中身: ツールバーで選んだもの（画面の表 projectViews のうちツールパネルに置けるもの）。
 * keepAlive の画面（ブラウザ）はほかの中身を見ている間も隠して置く（ページ・ログインの状態・書きかけを保つ）。ほかの中身は見ているものだけ描く（ToolViewBody）。
 * メインのウィンドウのツールパネルと、ツールパネルの別ウィンドウ（PopoutToolPanel）で同じものを描く。
 * visible: 見せているか（メインのウィンドウのツールパネルは閉じていても描いておくので、開いている間だけ ⌘K の「いま見ているもの」にして、開いたことを覚える）。
 * 中身の枠の data-tool-view は ⌘K から開いたときのピントの先（toolBarViews.ts）
 */
export function ToolPanelBody({ projectId, frame, visible = true }: { projectId: number; frame?: PanelFrame; visible?: boolean }) {
  // ほかの中身へ移る前に、いまの中身の書きかけ（DB の表の変更など）を聞く（やめたら覚えた中身を元に戻す）
  const view = useLeaveGuard(
    useToolView(projectId),
    (v) => projectViewSurface({ place: "toolPanel", projectId, view: v }),
    (v) => {
      writeSetting(storage.settings.sideView(projectId), v);
      dropOtherToolViewRequests(projectId, v);
    },
    "ツールパネルの中身を切り替えます。",
  );
  useOpenedHere(visible ? viewRecentRef(projectId, view) : null);
  const project = useProjects().projectsById.get(projectId);
  if (!project) return null;
  const views = availableProjectViews("toolPanel", isCommonProject(project));
  const shown = views.find((v) => v.id === view);
  return (
    <>
      {views
        .filter((v) => v.keepAlive)
        .map((v) => (
          <div key={v.id} className="tool-panel-browser" hidden={view !== v.id} data-tool-view={v.id} tabIndex={-1}>
            <PageVisible visible={view === v.id}>
              <ToolViewContent project={project} def={v} frame={frame} visible={visible && view === v.id} />
            </PageVisible>
          </div>
        ))}
      {shown && !shown.keepAlive && <ToolViewBody key={projectId} project={project} def={shown} frame={frame} visible={visible} />}
    </>
  );
}
