// updates が拡張点に出すもの（app/renderer/registry.ts が入れる）: 設定の節「Kickoff について」（と、節が自分で描く項目）・設定の上の更新の知らせ・⚙ の印・メインの知らせを受ける hook
import { settingsItems, settingsSections, settingsSlots } from "@/features/settings/ui";
import { appHosts } from "@/foundation/ui/shell/points";
import { aboutItems, aboutSection, updateBadgeSlot, updateNoticeSlot, updatesHost } from "./appSettings";

export const contributes = [
  settingsSections.item(aboutSection),
  ...aboutItems.map((i) => settingsItems.item(i)),
  settingsSlots.item(updateNoticeSlot),
  settingsSlots.item(updateBadgeSlot),
  appHosts.item(updatesHost),
];
