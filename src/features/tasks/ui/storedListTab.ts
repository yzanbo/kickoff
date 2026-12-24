// ツールパネルのタスクの一覧のタブ（保存の値の一覧と名前。storage.ts は同じフォルダの純粋なファイルしか読めないので、ここに置く）
/** タブ（並びの順。初めは先頭） */
export const LIST_TABS = ["tasks", "candidates"] as const;
export type ListTab = (typeof LIST_TABS)[number];
export const LIST_TAB_LABELS: Record<ListTab, string> = { tasks: "タスク", candidates: "タスク候補" };
