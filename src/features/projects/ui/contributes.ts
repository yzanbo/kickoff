// projects が拡張点に出すもの（app/renderer/registry.ts が入れる）: プロジェクトの画面の行き先・ゴミ箱の画面・チャットの右の欄のプロジェクトの画面のタブの種類・
// プロジェクトの設定の節（基本情報・参照資料・削除）・ツールパネルの別ウィンドウ・⌥⌘B・⌘K のプロジェクト・その場所だけで効くキー（移動先のプロジェクトの欄・タグの欄）
import { openTargets } from "@/foundation/ui/navigation/open";
import { popoutKinds } from "@/foundation/ui/navigation/popout";
import { panelTabs } from "@/features/panel/ui";
import { settingsItems, settingsSections } from "@/features/settings/ui";
import { projectViewTabKind } from "./chatSideView";
import { projectViewTarget } from "./openTargets";
import { toolViewContributions, toolViewNthCommand } from "./toolPanel/toolViewKeys";
import { basicSection, deleteSection, referencesSection } from "./settings/settingsSections";
import { projectTrashKind, trashedProjectsItem, trashView } from "./trashView";
import { trashKinds } from "@/features/trash/ui";
import { toolPanelPopout, viewPopout } from "./popoutKinds";
import { commands, keyItems } from "@/foundation/ui/commands";
import { toolPanelToggles } from "./toolPanel/useToolPanel";
import { paletteSources } from "@/features/palette/ui";
import { projectPaletteSource, viewPaletteSource } from "./paletteSources";
import { appHosts } from "@/foundation/ui/shell/points";
import { projectsHosts } from "./appHosts";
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
  popoutKinds.item(toolPanelPopout),
  popoutKinds.item(viewPopout),
  paletteSources.item(projectPaletteSource),
  paletteSources.item(viewPaletteSource),
  switchViewCommand,
  toolViewNthCommand,
  commands.item({
    id: "projects.toggleToolPanel",
    title: "ツールパネルの開閉",
    // ⌥ を押すと文字が変わるので、キーの位置で見る
    keys: "alt+mod+code:KeyB",
    evenIfHandled: true,
    run: () => toolPanelToggles.run(),
  }),
  ...keyItems(projectsKeys),
  // アプリのダイアログ（新しいプロジェクト・プロジェクトがないときの案内）
  ...projectsHosts.map((h) => appHosts.item(h)),
  // ツールパネルで開く頼みの受け手（ほかのウィンドウから）
  ...toolViewHosts.map((h) => appHosts.item(h)),
];
