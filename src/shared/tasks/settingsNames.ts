// tasks の設定の節の名前と探す言葉（設定の登録・⌘K・AI の探すツールが読む）
import type { SettingsSectionName } from "@shared/settings/settingsNames";

export const TASK_PROMPT_SECTION_NAME = { scope: "project", id: "tasks", label: "タスクの頼み方", words: ["たすくのたのみかた", "tanomikata", "task", "tasks", "prompt"] } as const satisfies SettingsSectionName;
