// browser が拡張点に出すもの（app/renderer/registry.ts が入れる）: ブラウザのタブの種類（と AI に返す説明）・欄 2 つ（ツールパネル・ブラウザの別ウィンドウ）と、ブラウザで開く行き先、ツールパネルのブラウザの画面・
// アプリの設定の節と、節が自分で描く項目・その場所だけで効くキー（⇧⌘R キャッシュを使わずに読み込み直す。アプリのメニューの「表示」にも置く）・
// ⌘K のブラウザのタブ（ほかのウィンドウのタブを知らせ合う受け手も）
import { keyItems } from "@/foundation/ui/commands";
import { appMenuItems } from "@/foundation/ui/shell/appMenu";
import { settingsItems, settingsSections } from "@/features/settings/ui";
import { openTargets } from "@/foundation/ui/navigation/open";
import { panelSurfaces, panelTabs } from "@/features/panel/ui";
import { browserTabKind } from "./panel/tabKind";
import { browserWindowSurface, toolPanelSurface } from "./panel/browserSurfaces";
import { browserTarget } from "./openTargets";
import { toolViewContributions } from "@/features/projects/ui";
import { browserView } from "./projectViews";
import { popoutKinds } from "@/foundation/ui/navigation/popout";
import { browserPopout } from "./popoutKinds";
import { browserSection, browserSettingsItems } from "./settings/appSettings";
import { appHosts } from "@/foundation/ui/shell/points";
import { agentBrowserHost } from "./appHosts";
import { paletteSources } from "@/features/palette/ui";
import { browserTabPaletteSource } from "./paletteSources";
import { browserWindowTabsHost } from "./windowTabs";
import { describeTab, userViewTabs } from "@/features/userView/ui";
import { browserKeys } from "./keys";
import { hardReloadOfFocused } from "./useBrowserKeys";

export const contributes = [
  panelTabs.item(browserTabKind),
  userViewTabs.item(describeTab("browser", (t) => ({ kind: "browser", url: t.current ?? t.url, title: t.title }))),
  panelSurfaces.item(toolPanelSurface), panelSurfaces.item(browserWindowSurface), openTargets.item(browserTarget), ...toolViewContributions(browserView), popoutKinds.item(browserPopout), settingsSections.item(browserSection), appHosts.item(agentBrowserHost),
  appHosts.item(browserWindowTabsHost), paletteSources.item(browserTabPaletteSource),
  ...browserSettingsItems.map((i) => settingsItems.item(i)),
  ...keyItems(browserKeys),
  appMenuItems.item({ id: browserKeys.hardReload.id, place: "view", order: 20, run: () => void hardReloadOfFocused.run() }),
];
