// remoteImages が拡張点に出すもの（app/renderer/registry.ts が入れる）: アプリの設定の節と、節が自分で描く項目
import { settingsItems, settingsSections } from "@/features/settings/ui";
import { linksItems, linksSection } from "./settings/appSettings";

export const contributes = [settingsSections.item(linksSection), ...linksItems.map((i) => settingsItems.item(i))];
