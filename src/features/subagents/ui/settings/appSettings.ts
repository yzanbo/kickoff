// サブエージェントがアプリの設定の「表示」に出す欄
import type { SettingsItemDef } from "@/features/settings/ui";
import { SubagentConfirmArchiveField, SubagentOpenField } from "./DisplayFields";
import { SUBAGENT_CONFIRM_ARCHIVE_ITEM_NAME, SUBAGENT_OPEN_ITEM_NAME } from "@shared/subagents/settingsNames";

export const subagentOpenItem: SettingsItemDef = { ...SUBAGENT_OPEN_ITEM_NAME, order: 110, Component: SubagentOpenField };
export const subagentConfirmArchiveItem: SettingsItemDef = { ...SUBAGENT_CONFIRM_ARCHIVE_ITEM_NAME, order: 115, Component: SubagentConfirmArchiveField };
