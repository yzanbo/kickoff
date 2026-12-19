// 入力欄がアプリの設定に出す欄: 「表示」のチャット欄の大きさ・入力欄の要約の入れ方
import type { SettingsItemDef } from "@/features/settings/ui";
import { ComposerCompactField, ComposerSummaryField } from "./DisplayFields";
import { COMPOSER_COMPACT_ITEM_NAME, COMPOSER_SUMMARY_ITEM_NAME } from "@shared/composer/settingsNames";

export const composerCompactItem: SettingsItemDef = { ...COMPOSER_COMPACT_ITEM_NAME, order: 20, Component: ComposerCompactField };
export const composerSummaryItem: SettingsItemDef = { ...COMPOSER_SUMMARY_ITEM_NAME, order: 25, Component: ComposerSummaryField };
