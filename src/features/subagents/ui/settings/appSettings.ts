// サブエージェントがアプリの設定に出す欄: 「表示」のサブエージェントを開く場所
import type { SettingsItemDef } from "@/features/settings/ui";
import { SubagentOpenField } from "./DisplayFields";
import { SUBAGENT_OPEN_ITEM_NAME } from "@shared/subagents/settingsNames";

export const subagentOpenItem: SettingsItemDef = { ...SUBAGENT_OPEN_ITEM_NAME, order: 110, Component: SubagentOpenField };
