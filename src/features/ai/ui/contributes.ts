// ai が拡張点に出すもの（app/renderer/registry.ts が入れる）: アプリ・プロジェクトの設定の節・ステータスバーのチップと使用状況・その場所だけで効くキー
import { keyItems } from "@/foundation/ui/commands";
import { statusBarItems } from "@/foundation/ui/shell/points";
import { settingsItems, settingsSections } from "@/features/settings/ui";
import { projectAiItems, projectAiSection } from "./settings/settingsSections";
import { usageSection, connectionSection, aiDefaultsSection, usageItems, connectionItems, aiDefaultsItems } from "./settings/appSettings";
import { toolNoticesStatusBarItem, usageStatusBarItem } from "./statusBarItems";
import { aiKeys } from "./keys";

export const contributes = [
  settingsSections.item(projectAiSection),
  settingsSections.item(usageSection),
  settingsSections.item(connectionSection),
  settingsSections.item(aiDefaultsSection),
  ...[...usageItems, ...connectionItems, ...aiDefaultsItems, ...projectAiItems].map((i) => settingsItems.item(i)),
  statusBarItems.item(toolNoticesStatusBarItem),
  statusBarItems.item(usageStatusBarItem),
  ...keyItems(aiKeys),
];
