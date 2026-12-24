// タスクやワークツリーを片付けるときの、チャットの扱い（タスクの片付けと、PR の知らせの片付けで同じ値・同じ言葉を使う）

/** チャットの扱い（keep = そのまま残す・archive = アーカイブする・delete = Kickoff のゴミ箱に入れる。どちらも子孫ごと） */
export const CHAT_CLEANUP_ACTIONS = ["keep", "archive", "delete"] as const;
export type ChatCleanupAction = (typeof CHAT_CLEANUP_ACTIONS)[number];
export const CHAT_CLEANUP_ACTION_LABELS: Record<ChatCleanupAction, string> = { keep: "そのまま", archive: "アーカイブ", delete: "削除" };

/** チャットを一覧から外す扱い（「そのまま」のほか） */
export type ChatRemoveAction = Exclude<ChatCleanupAction, "keep">;

/** 実際に効く扱い（片付けるチャットがなければ、選んでいても「そのまま」） */
export const effectiveChatCleanup = (chatCount: number, action: ChatCleanupAction): ChatCleanupAction => (chatCount > 0 ? action : "keep");
