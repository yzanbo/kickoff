import type { PopoutRoute } from "@/foundation/ui/navigation/popout";
import { useDeclareWindowPlace } from "@/foundation/ui/navigation/windowPlace";
import { PopoutTabWindow, type PanelTab } from "@/features/panel/ui";
import { useBrowserWindowKeys } from "./useBrowserKeys";

type BrowserRoute = Extract<PopoutRoute, { kind: "browser" }>;

/** 移したブラウザのタブ（ページは URL で開き直す。webview はウィンドウをまたげない） */
const firstTab = (route: BrowserRoute): PanelTab => ({ kind: "browser", key: route.key, url: route.url, title: route.title });

/** ブラウザの別ウィンドウ（タブの列を持ち、ほかのブラウザのタブも足せる。欄 win） */
export function BrowserTabWindowPage({ route }: { route: BrowserRoute }) {
  // タブの列にピントがあるとき・どこにもないときも、ブラウザのタブのキー（⌘T・⌘L など）を見ているタブで受ける
  useBrowserWindowKeys();
  // このウィンドウの ⌘K は、このタブの列のプロジェクトのものを探す（タブはプロジェクトを持たないので、移してきた欄のプロジェクト。なければ本体のツールバーのプロジェクト）
  useDeclareWindowPlace(route.projectId === null ? null : { projectId: route.projectId });
  return <PopoutTabWindow route={route} surface="win" first={firstTab as (route: PopoutRoute) => PanelTab} />;
}
