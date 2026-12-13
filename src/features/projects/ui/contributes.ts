// projects が拡張点に出すもの（app/renderer/registry.ts が入れる）: プロジェクトの画面の行き先・ゴミ箱の画面・チャットの右の欄のプロジェクトの画面のタブの種類・
// プロジェクトの設定の節（基本情報・参照資料・削除）と、節が自分で描く項目・ツールパネルの別ウィンドウ・⌥⌘B・⌘K のプロジェクトと画面と設定（見せた設定の節を最近開いたものへ）・
// その場所だけで効くキー（移動先のプロジェクトの欄・タグの欄）
import { openTargets } from "@/foundation/ui/navigation/open";
import { popoutKinds } from "@/foundation/ui/navigation/popout";
import { panelTabs } from "@/features/panel/ui";
import { settingsItems, settingsSections, settingsWatchers } from "@/features/settings/ui";
import { projectViewTabKind } from "./chatSideView";
import { projectViewTarget } from "./openTargets";
import { toggleToolPanelCommand, toolViewContributions, toolViewNthCommand } from "./toolPanel/toolViewKeys";
import { basicSection, deleteSection, projectSettingsItems, referencesSection } from "./settings/settingsSections";
import { projectTrashKind, trashedProjectsItem, trashView } from "./trashView";
import { trashKinds } from "@/features/trash/ui";
import { toolPanelPopout, viewPopout } from "./popoutKinds";
import { keyItems } from "@/foundation/ui/commands";
import { paletteSources } from "@/features/palette/ui";
import { projectPaletteSource, settingsPaletteSource, trashPaletteSource, viewPaletteSource } from "./paletteSources";
import { settingsRecentWatcher } from "./settingsRecents";
import { appHosts } from "@/foundation/ui/shell/points";
import { projectsHosts } from "./appHosts";
import { toolPanelWorktreeAnswerHost } from "./toolPanel/toolPanelWorktreeAsk";
import { toolViewHosts } from "./toolPanel/toolViewOpenRequests";
import { projectsKeys } from "./keys";
import { switchViewCommand } from "./page/viewSwitchKeys";

export const contributes = [
  openTargets.item(projectViewTarget),
  ...toolViewContributions(trashView),
  trashKinds.item(projectTrashKind),
  settingsItems.item(trashedProjectsItem),
  panelTabs.item(projectViewTabKind),
  settingsSections.item(basicSection),
  settingsSections.item(referencesSection),
  settingsSections.item(deleteSection),
  ...projectSettingsItems.map((i) => settingsItems.item(i)),
  popoutKinds.item(toolPanelPopout),
  popoutKinds.item(viewPopout),
  paletteSources.item(projectPaletteSource),
  paletteSources.item(viewPaletteSource),
  paletteSources.item(settingsPaletteSource),
  paletteSources.item(trashPaletteSource),
  settingsWatchers.item(settingsRecentWatcher),
  switchViewCommand,
  toolViewNthCommand,
  toggleToolPanelCommand,
  ...keyItems(projectsKeys),
  // アプリのダイアログ（新しいプロジェクト・プロジェクトがないときの案内・外から開くプロジェクトの設定）
  ...projectsHosts.map((h) => appHosts.item(h)),
  // ツールパネルで開く頼みの受け手（ほかのウィンドウから）
  ...toolViewHosts.map((h) => appHosts.item(h)),
  appHosts.item(toolPanelWorktreeAnswerHost),
];
