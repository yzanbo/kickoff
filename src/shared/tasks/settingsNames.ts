// tasks の設定の節と項目の名前と探す言葉（設定の登録・欄の文言・⌘K・AI の探すツールが読む）
import type { FeatureSettingsNames, SettingsItemName, SettingsSectionName } from "@shared/settings/settingsNames";
import { TASK_PROMPT_KIND_LABELS, TASK_PROMPT_KINDS, type TaskPromptKind } from "./prompts";

export const TASK_PROMPT_SECTION_NAME = { scope: "project", id: "tasks", common: true, label: "タスクの頼み方", words: ["たすくのたのみかた", "tanomikata", "task", "tasks", "prompt"] } as const satisfies SettingsSectionName;

/** 「タスクの頼み方」の節が自分で描く、種類ごとの頼み方の欄（画面の上から順。名前は欄の名前「「<ボタンの名前>」の頼み方」。共通の設定にも出す） */
const taskPrompt = (kind: TaskPromptKind, words: readonly string[]): SettingsItemName => ({
  scope: "project",
  section: "tasks",
  id: `tasks.${kind}Prompt`,
  common: true,
  label: `「${TASK_PROMPT_KIND_LABELS[kind]}」の頼み方`,
  words,
});
export const TASK_PROMPT_ITEM_NAMES = {
  research: taskPrompt("research", ["しらべるのたのみかた", "しらべる", "shiraberu", "research", "investigate", "prompt"]),
  execute: taskPrompt("execute", ["じっこうするのたのみかた", "じっこう", "jikkou", "execute", "run", "prompt"]),
  continue: taskPrompt("continue", ["つづけるのたのみかた", "つづける", "tsuzukeru", "continue", "resume", "prompt"]),
  review: taskPrompt("review", ["れびゅーをたのむのたのみかた", "れびゅー", "rebyuu", "review", "code review", "prompt"]),
  review_fix: taskPrompt("review_fix", ["れびゅーしてきをなおすのたのみかた", "れびゅーしてき", "してきしゅうせい", "review fix", "findings", "prompt"]),
} as const satisfies Record<TaskPromptKind, SettingsItemName>;
/** 「タスクの頼み方」の節が自分で描く項目の並び（画面の上から順。drawnSettingsItems でこの順に登録する） */
export const TASK_PROMPT_DRAWN_ITEMS: readonly SettingsItemName[] = TASK_PROMPT_KINDS.map((kind) => TASK_PROMPT_ITEM_NAMES[kind]);

/** tasks の設定の名前の束（画面の並び） */
export const TASKS_SETTINGS_NAMES: FeatureSettingsNames = {
  sections: [TASK_PROMPT_SECTION_NAME],
  items: [...TASK_PROMPT_DRAWN_ITEMS],
};
