// devices が拡張点に出すもの（app/renderer/registry.ts が入れる）: アプリの設定の節「スマホ連携」・「接続」のサーバーのカード・ステータスバーの接続のチップ
import { statusBarItems } from "@/foundation/ui/shell/points";
import { settingsItems, settingsSections } from "@/features/settings/ui";
import { mobileSection, serverStatusItem } from "./settings/appSettings";
import { connectionStatusBarItem } from "./statusBar/statusBarItems";

export const contributes = [settingsSections.item(mobileSection), settingsItems.item(serverStatusItem), statusBarItems.item(connectionStatusBarItem)];
