// 状態ごとの一覧（作業中・回答待ち・未読・失敗のチャットの一覧。⌘⇧A）の値と文言（画面の保存と部品が同じ表を読む）

/** まとめ方（none = まとめない / project = プロジェクト別 / task = タスク別。並びは切り替えと設定の欄の順） */
export const ACTIVE_CHATS_GROUPINGS = ["none", "project", "task"] as const;
export type ActiveChatsGrouping = (typeof ACTIVE_CHATS_GROUPINGS)[number];
/** 「タスク別」「タスクなし」はサイドバーのまとめ方と同じ言葉 */
export const ACTIVE_CHATS_GROUPING_LABELS: Record<ActiveChatsGrouping, string> = { none: "まとめない", project: "プロジェクト別", task: "タスク別" };
