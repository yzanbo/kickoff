// storage が拡張点に出すもの（app/renderer/registry.ts が入れる）: アプリの設定の節「ストレージ」
import { settingsItems, settingsSections } from "@/features/settings/ui";
import { storageSection, storageUsageItem } from "./settings/appSettings";

export const contributes = [settingsSections.item(storageSection), settingsItems.item(storageUsageItem)];
