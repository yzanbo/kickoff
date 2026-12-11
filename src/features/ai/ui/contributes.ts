// ai が拡張点に出すもの（app/renderer/registry.ts が入れる）: アプリ・プロジェクトの設定の節・ステータスバーのチップと使用状況・その場所だけで効くキー
import { keyItems } from "@/foundation/ui/commands";
import { statusBarItems } from "@/foundation/ui/shell/points";
import { settingsSections } from "@/features/settings/ui";
import { projectAiSection } from "./settings/settingsSections";
import { usageSection, connectionSection, aiDefaultsSection } from "./settings/appSettings";
import { toolNoticesStatusBarItem, usageStatusBarItem } from "./statusBarItems";
import { aiKeys } from "./keys";

export const contributes = [
  settingsSections.item(projectAiSection),
  settingsSections.item(usageSection),
  settingsSections.item(connectionSection),
  settingsSections.item(aiDefaultsSection),
  statusBarItems.item(toolNoticesStatusBarItem),
  statusBarItems.item(usageStatusBarItem),
  ...keyItems(aiKeys),
];
