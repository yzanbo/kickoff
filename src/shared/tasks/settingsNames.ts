// tasks の設定の節と項目の名前と探す言葉（設定の登録・欄の文言・⌘K・AI の探すツールが読む）
import type { FeatureSettingsNames, SettingsItemName, SettingsSectionName } from "@shared/settings/settingsNames";
import { TASK_PROMPT_KIND_LABELS, TASK_PROMPT_KINDS, type TaskPromptKind } from "./prompts";

export const TASK_PROMPT_SECTION_NAME = {
  scope: "project",
  id: "tasks",
  common: true,
  label: "タスク",
  words: ["たすく", "たすくのたのみかた", "tanomikata", "task", "tasks", "branch", "prompt"],
} as const satisfies SettingsSectionName;

/** プロジェクトごとのブランチ名接頭辞の固定設定（共通プロジェクトでは非表示にするため common は付けない） */
export const TASK_BRANCH_PREFIX_ITEM_NAME = {
  scope: "project",
  section: "tasks",
  id: "tasks.branchPrefix",
  label: "ブランチ名の接頭辞",
  words: ["ぶらんちめいのせっとうじ", "ぶらんちめい", "せっとうじ", "branch", "prefix", "task"],
} as const satisfies SettingsItemName;

/** 「タスク」の節が自分で描く、種類ごとの頼み方の欄（画面の上から順。名前は欄の名前「「<ボタンの名前>」の頼み方」。共通の設定にも出す） */
const taskPrompt = (kind: TaskPromptKind, words: readonly string[]): SettingsItemName => ({
  scope: "project",
  section: "tasks",
  id: `tasks.${kind}Prompt`,
  common: true,
  label: `「${TASK_PROMPT_KIND_LABELS[kind]}」の頼み方`,
  words,
});
export const TASK_PROMPT_ITEM_NAMES = {
  spec_review: taskPrompt("spec_review", ["しようれびゅーかいしのたのみかた", "しようれびゅー", "さいれびゅー", "shiyou", "spec review", "prompt"]),
  spec_fix: taskPrompt("spec_fix", ["しようしゅうせいかいしのたのみかた", "しようしゅうせい", "shiyou", "spec fix", "findings", "prompt"]),
  design: taskPrompt("design", ["せっけいをたのむのたのみかた", "せっけい", "sekkei", "design", "prompt"]),
  execute: taskPrompt("execute", ["じっこうするのたのみかた", "じっこう", "jikkou", "execute", "run", "prompt"]),
  continue: taskPrompt("continue", ["つづけるのたのみかた", "つづける", "tsuzukeru", "continue", "resume", "prompt"]),
  review: taskPrompt("review", ["じっそうごれびゅーをたのむのたのみかた", "じっそうごれびゅー", "れびゅー", "rebyuu", "review", "code review", "prompt"]),
  review_fix: taskPrompt("review_fix", ["じっそうごれびゅーしてきをなおすのたのみかた", "れびゅーしてき", "してきしゅうせい", "review fix", "findings", "prompt"]),
} as const satisfies Record<TaskPromptKind, SettingsItemName>;
/** 「タスク」の節が自分で描く項目の並び（画面の上から順。drawnSettingsItems でこの順に登録する） */
export const TASK_PROMPT_DRAWN_ITEMS: readonly SettingsItemName[] = [
  TASK_BRANCH_PREFIX_ITEM_NAME,
  ...TASK_PROMPT_KINDS.map((kind) => TASK_PROMPT_ITEM_NAMES[kind]),
];

/** tasks の設定の名前の束（画面の並び） */
export const TASKS_SETTINGS_NAMES: FeatureSettingsNames = {
  sections: [TASK_PROMPT_SECTION_NAME],
  items: [...TASK_PROMPT_DRAWN_ITEMS],
};
