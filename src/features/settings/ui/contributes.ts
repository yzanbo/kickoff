// settings が拡張点に出すもの（app/renderer/registry.ts が入れる）: ⌘, 設定・⌘/ ショートカットの一覧・「表示」と「ショートカット」の節とテーマの欄・ステータスバーの歯車
import { appHosts, statusBarItems } from "@/foundation/ui/shell/points";
import { settingsItems, settingsSections } from "./points";
import { displaySection, shortcutsItems, shortcutsSection, themeItem } from "./appSettings";
import { openSettingsCommand, shortcutsCommand } from "./commands";
import { settingsStatusBarItem } from "./statusBarItems";
import { settingsHost } from "./appHosts";

export const contributes = [
  openSettingsCommand,
  shortcutsCommand,
  settingsSections.item(displaySection),
  settingsSections.item(shortcutsSection),
  ...shortcutsItems.map((i) => settingsItems.item(i)),
  settingsItems.item(themeItem),
  statusBarItems.item(settingsStatusBarItem),
  appHosts.item(settingsHost),
];
