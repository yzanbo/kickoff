// terminal が拡張点に出すもの（app/renderer/registry.ts が入れる）: ターミナルのタブの種類（と AI に返す説明）とフッターの欄・⌃` / ⌘J・⌃⇧`・キーの宣言・
// ⌘K のターミナル
import { settingsItems, settingsSections } from "@/features/settings/ui";
import { panelSurfaces, panelTabs } from "@/features/panel/ui";
import { terminalTabKind } from "./terminalTabKind";
import { bottomSurface } from "./bottom/bottomSurface";
import { popoutKinds } from "@/foundation/ui/navigation/popout";
import { terminalPopout } from "./popoutKinds";
import { keyItems } from "@/foundation/ui/commands";
import { newTerminalCommand, toggleBottomCommand } from "./commands";
import { terminalItems, terminalSection } from "./settings/appSettings";
import { describeTab, userViewTabs } from "@/features/userView/ui";
import { appHosts } from "@/foundation/ui/shell/points";
import { stoppedTabsHost } from "./stoppedTabs";
import { terminalKeys } from "./keys";
import { paletteSources } from "@/features/palette/ui";
import { terminalPaletteSource } from "./paletteSources";

export const contributes = [
  panelTabs.item(terminalTabKind),
  userViewTabs.item(describeTab("terminal", (t) => ({ kind: "terminal", label: t.title ?? t.label, project_id: t.projectId }))),
  panelSurfaces.item(bottomSurface),
  popoutKinds.item(terminalPopout),
  // ワークツリーを消して止めたシェルのタブを閉じる（どのウィンドウでも）
  appHosts.item(stoppedTabsHost),
  paletteSources.item(terminalPaletteSource),
  toggleBottomCommand,
  newTerminalCommand,
  ...keyItems(terminalKeys),
  // アプリの設定の節と、節が自分で描く項目
  settingsSections.item(terminalSection),
  ...terminalItems.map((i) => settingsItems.item(i)),
];
