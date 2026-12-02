// projects の別ウィンドウの種類（URL の項目・中身・戻し方。ui/contributes.ts が popoutKinds に入れる）: 右サイドバー・右サイドバーの画面だけ
import type { PopoutKind } from "@/foundation/ui/navigation/popout";
import { panelKey, setPanelOpen } from "@/features/panel/ui";
import { PopoutSideChat, returnSideWindow } from "./rightSidebar/PopoutRightSidebar";
import { PopoutProjectView } from "./rightSidebar/PopoutProjectView";
import { showSideView } from "./rightSidebar/sideView";
import { SideWindowPin, ViewWindowPin } from "./rightSidebar/WindowPinButton";

declare module "@/foundation/ui/navigation/popout" {
  interface PopoutParamsMap {
    /** 右サイドバー（アプリに 1 つ。メインのウィンドウで開いているプロジェクトの欄を出す） */
    side: Record<never, never>;
    /** 右サイドバーの画面だけ（プロジェクトと画面ごとに 1 つ。右端の列の右クリック・⇧クリック） */
    view: { projectId: number; view: string };
  }
}

export const sidePopout: PopoutKind<"side"> = {
  kind: "side",
  fields: {},
  label: "右サイドバー",
  Page: PopoutSideChat,
  BarTools: SideWindowPin,
  dockLabel: () => ({ label: "右サイドバーに戻す", tip: "メインのウィンドウの右サイドバーで開き直して、このウィンドウを閉じる" }),
  // 欄の状態ごとメインのウィンドウに戻す（開いて戻す。受け取ったメインのウィンドウが docked を送る）
  returnSelf: () => returnSideWindow(true),
};

export const viewPopout: PopoutKind<"view"> = {
  kind: "view",
  fields: { projectId: { kind: "number", param: "project" }, view: "string" },
  label: "右サイドバーの画面",
  Page: PopoutProjectView,
  BarTools: ViewWindowPin,
  dockLabel: () => ({ label: "右サイドバーで開く", tip: "メインのウィンドウの右サイドバーでこの画面を開いて、このウィンドウを閉じる（開いていたタブは右サイドバーとは別に覚えたまま）" }),
  // 中身は移さず、メインの右サイドバーでその画面を開くだけ（このウィンドウの開いたタブは、次にこの画面のウィンドウを開いたときに戻る）
  dock: (route) => {
    showSideView(route.projectId, route.view);
    setPanelOpen(panelKey("side", route.projectId), true);
  },
};
