// browser の別ウィンドウの種類（URL の項目・中身・戻し方。ui/contributes.ts が popoutKinds に入れる）
import type { PopoutKind } from "@/foundation/ui/navigation/popout";
import { panelKey, reopenInPanel, returnTabWindow } from "@/features/panel/ui";
import { BrowserTabWindowPage } from "./BrowserTabWindowPage";

declare module "@/foundation/ui/navigation/popout" {
  interface PopoutParamsMap {
    /**
     * パネルのブラウザのタブ（panel は移す元の欄 = 戻す先。key はタブのキー。ページは url で開き直す）。
     * projectId はどのプロジェクトの欄か（AI の操作に使う。プロジェクトの欄でなければ null）。
     * again: 1 は、始まりのタブが同じ、別のウィンドウ（ウィンドウの中から始まりのタブをまた外へ出したとき。panel の tabs/popOutTab.ts の apartFrom）
     */
    browser: { panel: string; key: string; url: string; title: string; projectId: number | null; again?: number };
  }
}

export const browserPopout: PopoutKind<"browser"> = {
  kind: "browser",
  fields: { panel: "string", key: "string", projectId: { kind: "number|null", param: "project" }, title: { kind: "text", fallback: "" }, url: "text", again: "number?" },
  label: "ブラウザ",
  tabs: true,
  takesReopened: true,
  Page: BrowserTabWindowPage,
  // ⌘F はページの中の検索
  find: false,
  dockLabel: () => ({ label: "ツールパネルに戻す", tip: "メインのウィンドウのツールパネルで開き直して、このウィンドウを閉じる" }),
  // タブをすべてツールパネルに戻す
  returnSelf: (route) => returnTabWindow(route, "win"),
  // ブラウザはツールパネルだけに置く（ブラウザの別ウィンドウから、さらに移したタブも）
  dock: (route) => reopenInPanel(route.projectId !== null ? panelKey("side", route.projectId) : route.panel, { key: route.key, kind: "browser", url: route.url, title: route.title }),
};
