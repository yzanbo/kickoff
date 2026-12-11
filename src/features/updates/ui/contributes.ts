// updates が拡張点に出すもの（app/renderer/registry.ts が入れる）: 設定の節「Kickoff について」・設定の上の更新の知らせ・⚙ の印・メインの知らせを受ける hook
import { settingsItems, settingsSections } from "@/features/settings/ui";
import { appHosts } from "@/foundation/ui/shell/points";
import { aboutSection, updateBadgeItem, updateNoticeItem, updatesHost } from "./appSettings";

export const contributes = [settingsSections.item(aboutSection), settingsItems.item(updateNoticeItem), settingsItems.item(updateBadgeItem), appHosts.item(updatesHost)];
