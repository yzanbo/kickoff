// 状態ごとの一覧（作業中・回答待ち・未読・失敗のチャットの一覧。⌘⇧A と見出しの組の下）の値と文言（画面の保存と部品が同じ表を読む）

/** まとめ方（none = まとめない / project = プロジェクト別 / task = タスク別。並びは切り替えと設定の欄の順） */
export const ACTIVE_CHATS_GROUPINGS = ["none", "project", "task"] as const;
export type ActiveChatsGrouping = (typeof ACTIVE_CHATS_GROUPINGS)[number];
/** 「タスク別」「タスクなし」はサイドバーのまとめ方と同じ言葉 */
export const ACTIVE_CHATS_GROUPING_LABELS: Record<ActiveChatsGrouping, string> = { none: "まとめない", project: "プロジェクト別", task: "タスク別" };

/** 見出しの組と、組の下の一覧の範囲（project = このプロジェクト / all = すべて。並びは見出しの組の左からの順） */
export const ACTIVE_SCOPES = ["project", "all"] as const;
export type ActiveScope = (typeof ACTIVE_SCOPES)[number];
/**
 * 範囲の文言（範囲の言葉はここだけに置く）。name = 組の名前と、組の下の一覧の範囲の切り替え /
 * place = 文の中で場所を指す言葉（読み上げ・乗せたときの説明・空の文。「すべて」だけでは何のすべてか分からないため）
 */
export const ACTIVE_SCOPE_LABELS: Record<ActiveScope, { name: string; place: string }> = {
  project: { name: "このプロジェクト", place: "このプロジェクト" },
  all: { name: "すべて", place: "すべてのプロジェクト" },
};
