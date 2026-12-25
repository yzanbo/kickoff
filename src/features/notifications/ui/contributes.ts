// notifications が拡張点に出すもの（app/renderer/registry.ts が入れる）: アプリの設定の節と、節が自分で描く項目
import { settingsItems, settingsSections } from "@/features/settings/ui";
import { notificationsItems, notificationsSection } from "./settings/appSettings";
import { appHosts } from "@/foundation/ui/shell/points";
import { notificationsHosts } from "./appHosts";

export const contributes = [settingsSections.item(notificationsSection), ...notificationsItems.map((i) => settingsItems.item(i)), ...notificationsHosts.map((h) => appHosts.item(h))];
