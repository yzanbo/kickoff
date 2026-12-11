// settings が拡張点に出すもの（app/renderer/registry.ts が入れる）: ⌘, 設定・⌘/ ショートカットの一覧・「表示」と「ショートカット」の節とテーマの欄・ステータスバーの歯車
import { commands } from "@/foundation/ui/commands";
import { appHosts, statusBarItems } from "@/foundation/ui/shell/points";
import { DEFAULT_SETTINGS_SECTION, openSettings } from "./openSettings";
import { settingsItems, settingsSections } from "./points";
import { displaySection, shortcutsSection, themeItem } from "./appSettings";
import { shortcutsCommand } from "./commands";
import { settingsStatusBarItem } from "./statusBarItems";
import { settingsHost } from "./appHosts";

export const contributes = [
  // 別ウィンドウで押したら、本体のウィンドウを前に出して開く（ショートカットの一覧の ⌘/ も）
  commands.item({ id: "settings.open", title: "設定", keys: "mod+,", fromPopout: "main", run: () => openSettings(DEFAULT_SETTINGS_SECTION) }),
  shortcutsCommand,
  settingsSections.item(displaySection),
  settingsSections.item(shortcutsSection),
  settingsItems.item(themeItem),
  statusBarItems.item(settingsStatusBarItem),
  appHosts.item(settingsHost),
];
