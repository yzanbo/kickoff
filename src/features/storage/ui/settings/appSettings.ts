// storage がアプリの設定に出す節: ストレージ
import { HardDrive } from "lucide-react";
import type { SettingsItemDef, SettingsSectionDef } from "@/features/settings/ui";
import { StorageSettings, StorageUsage } from "@/features/storage/ui/StorageUsage";
import { STORAGE_SECTION_NAME, STORAGE_USAGE_ITEM_NAME } from "@shared/storage/settingsNames";

export const storageSection: SettingsSectionDef = { ...STORAGE_SECTION_NAME, icon: HardDrive, order: 165, Component: StorageSettings };
export const storageUsageItem: SettingsItemDef = { ...STORAGE_USAGE_ITEM_NAME, order: 0, Component: StorageUsage };
