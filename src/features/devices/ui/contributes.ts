// devices が拡張点に出すもの（app/renderer/registry.ts が入れる）: アプリの設定の節「スマホ連携」（と、節が自分で描く項目）・「接続」のサーバーのカード・ステータスバーの接続のチップ
import { statusBarItems } from "@/foundation/ui/shell/points";
import { settingsItems, settingsSections } from "@/features/settings/ui";
import { mobileItems, mobileSection, serverStatusItem } from "./settings/appSettings";
import { connectionStatusBarItem } from "./statusBar/statusBarItems";

export const contributes = [
  settingsSections.item(mobileSection),
  ...mobileItems.map((i) => settingsItems.item(i)),
  settingsItems.item(serverStatusItem),
  statusBarItems.item(connectionStatusBarItem),
];
