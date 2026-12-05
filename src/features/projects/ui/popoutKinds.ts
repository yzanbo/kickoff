// projects の別ウィンドウの種類（URL の項目・中身・戻し方。ui/contributes.ts が popoutKinds に入れる）: ツールパネル・ツールパネルの画面だけ
import type { PopoutKind } from "@/foundation/ui/navigation/popout";
import { panelKey, setPanelOpen } from "@/features/panel/ui";
import { PopoutToolPanel, returnToolPanelWindow } from "./toolPanel/PopoutToolPanel";
import { PopoutProjectView } from "./toolPanel/PopoutProjectView";
import { showToolView } from "./toolPanel/toolView";
import { ToolPanelWindowPin, ViewWindowPin } from "./toolPanel/windowPins";

declare module "@/foundation/ui/navigation/popout" {
  interface PopoutParamsMap {
    /** ツールパネル（アプリに 1 つ。メインのウィンドウで開いているプロジェクトの欄を出す。種類の名前は side のまま: URL の /popout/side とメインプロセスの POPOUT_KINDS が同じ名前で受けるため） */
    side: Record<never, never>;
    /** ツールパネルの画面だけ（プロジェクトと画面ごとに 1 つ。ツールバーの右クリック・⇧クリック） */
    view: { projectId: number; view: string };
  }
}

export const toolPanelPopout: PopoutKind<"side"> = {
  kind: "side",
  fields: {},
  label: "ツールパネル",
  tabs: true,
  Page: PopoutToolPanel,
  BarTools: ToolPanelWindowPin,
  dockLabel: () => ({ label: "ツールパネルに戻す", tip: "メインのウィンドウのツールパネルで開き直して、このウィンドウを閉じる" }),
  // 欄の状態ごとメインのウィンドウに戻す（開いて戻す。受け取ったメインのウィンドウが docked を送る）
  returnSelf: () => returnToolPanelWindow(true),
};

export const viewPopout: PopoutKind<"view"> = {
  kind: "view",
  fields: { projectId: { kind: "number", param: "project" }, view: "string" },
  label: "ツールパネルの画面",
  tabs: true,
  Page: PopoutProjectView,
  BarTools: ViewWindowPin,
  dockLabel: () => ({ label: "ツールパネルで開く", tip: "メインのウィンドウのツールパネルでこの画面を開いて、このウィンドウを閉じる（開いていたタブはツールパネルとは別に覚えたまま）" }),
  // 中身は移さず、メインのツールパネルでその画面を開くだけ（このウィンドウの開いたタブは、次にこの画面のウィンドウを開いたときに戻る）
  dock: (route) => {
    showToolView(route.projectId, route.view);
    setPanelOpen(panelKey("side", route.projectId), true);
  },
};
