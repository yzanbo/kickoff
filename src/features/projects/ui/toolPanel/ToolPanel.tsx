import "./ToolPanel.css";
import { useMemo, type CSSProperties } from "react";
import { cx } from "@/foundation/ui/lib/cx";
import { fieldScopeProps } from "@/foundation/ui/lib/fieldMemory";
import type { PanelFrame } from "@/features/panel/ui";
import { isCommonProject } from "@shared/projects/kinds";
import { availableProjectViews } from "@/features/projects/ui/projectViews";
import { useProjects } from "@/features/projects/ui/stores/projects";
import type { ToolPanelController } from "./useToolPanel";
import { ToolViewBody, ToolViewContent } from "./ToolViewBody";
import { useToolView } from "./toolView";
import { writeSetting } from "@/foundation/ui/storage";
import { storage } from "@/features/projects/ui/storage";
import { projectViewSurface, useLeaveGuard } from "@/features/projects/ui/viewLeave";

/**
 * ツールパネル（画面の右端。下のパネルより下まで）。ブラウザのタブはチャットタブと同じタブ（Panel）で、
 * ＋からブラウザを開ける。左端のつまみで幅を変える。閉じても要素は残し（幅 0）、開いていたページ・書きかけをなくさない
 */
export function ToolPanel({ panel }: { panel: ToolPanelController }) {
  const { width: { paneRef: widthPaneRef, ...width }, projectId, maximized, setMaximized } = panel;
  // タブの列の左端の「横幅いっぱいに広げる ⇔ 元の幅に戻す」
  const frame = useMemo<PanelFrame>(() => ({ maximize: { on: maximized, toggle: () => setMaximized(!maximized) } }), [maximized, setMaximized]);
  if (projectId === undefined) return null;
  return (
    <aside
      ref={widthPaneRef}
      className={cx("tool-panel slide-pane", panel.open && "open", maximized && "maximized", width.resizing && "resizing")}
      data-axis="x"
      // 開閉は幅の動きで見せる（中身は開いたときの幅のまま。動いている間に中身の並びが崩れないように）
      style={{ "--tool-panel-w": `${width.size}px` } as CSSProperties}
      inert={!panel.open}
      aria-hidden={!panel.open}
      aria-label="ツールパネル"
    >
      <div className="pane-resizer tool-panel-resizer" aria-label="ツールパネルの幅を変える" {...width.handle} />
      {/* 書く欄の画面の境目（ツールパネルの外を押して離れたら、戻ったときに欄のピントとキャレットを戻す。useFieldMemory） */}
      <div className="tool-panel-inner slide-pane-inner" {...fieldScopeProps}>
        {/* 上の行は信号機ボタン・右上のレイアウトの開閉と同じ行のウィンドウのドラッグ領域。タブの列はその下の行 */}
        <div className="panel-window-titlebar" aria-hidden />
        {/* 中身はチャットの囲いと同じ囲いに入れる（ツールバーと右上の開閉は窓の枠の側なので外） */}
        <div className="tool-panel-card">
          <ToolPanelBody projectId={projectId} frame={frame} />
        </div>
      </div>
    </aside>
  );
}

/**
 * ツールパネルの中身: ツールバーで選んだもの（画面の表 projectViews のうちツールパネルに置けるもの）。
 * keepAlive の画面（ブラウザ）はほかの中身を見ている間も隠して置く（ページ・ログインの状態・書きかけを保つ）。ほかの中身は見ているものだけ描く（ToolViewBody）。
 * メインのウィンドウのツールパネルと、ツールパネルの別ウィンドウ（PopoutToolPanel）で同じものを描く
 */
export function ToolPanelBody({ projectId, frame }: { projectId: number; frame?: PanelFrame }) {
  // ほかの中身へ移る前に、いまの中身の書きかけ（DB の表の変更など）を聞く（やめたら覚えた中身を元に戻す）
  const view = useLeaveGuard(
    useToolView(projectId),
    (v) => projectViewSurface({ place: "toolPanel", projectId, view: v }),
    (v) => writeSetting(storage.settings.sideView(projectId), v),
    "ツールパネルの中身を切り替えます。",
  );
  const project = useProjects().projectsById.get(projectId);
  if (!project) return null;
  const views = availableProjectViews("toolPanel", isCommonProject(project));
  const shown = views.find((v) => v.id === view);
  return (
    <>
      {views
        .filter((v) => v.keepAlive)
        .map((v) => (
          <div key={v.id} className="tool-panel-browser" hidden={view !== v.id}>
            <ToolViewContent project={project} def={v} frame={frame} />
          </div>
        ))}
      {shown && !shown.keepAlive && <ToolViewBody key={projectId} project={project} def={shown} frame={frame} />}
    </>
  );
}
