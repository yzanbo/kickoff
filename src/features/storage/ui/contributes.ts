// storage が拡張点に出すもの（app/renderer/registry.ts が入れる）: アプリの設定の節「ストレージ」・消し終えた知らせ
import { settingsItems, settingsSections } from "@/features/settings/ui";
import { appHosts } from "@/foundation/ui/shell/points";
import { storageRemovedHost } from "./storageRemovedHost";
import { storageSection, storageUsageItem } from "./settings/appSettings";

export const contributes = [settingsSections.item(storageSection), settingsItems.item(storageUsageItem), appHosts.item(storageRemovedHost)];
