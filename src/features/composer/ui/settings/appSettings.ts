// 入力欄がアプリの設定に出す欄: 「表示」のチャット欄の大きさ
import type { SettingsItemDef } from "@/features/settings/ui";
import { ComposerCompactField } from "./DisplayFields";
import { COMPOSER_COMPACT_ITEM_NAME } from "@shared/composer/settingsNames";

export const composerCompactItem: SettingsItemDef = { ...COMPOSER_COMPACT_ITEM_NAME, order: 20, Component: ComposerCompactField };
