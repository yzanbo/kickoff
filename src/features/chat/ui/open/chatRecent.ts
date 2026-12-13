// ⌘K の「最近開いたもの」でチャットを指すもの（⌘K の行・チャットの画面・開く受け手で同じものを作る）。
// チャットの ID はどのプロジェクトでも重ならず、チャットはほかのプロジェクトへ移せるので、プロジェクトは鍵に入れない（移しても最近開いたもの・使い方の点数が残る）
import type { RecentRef } from "@/features/palette/ui";

export const chatRecent = (chat: { id: number }): RecentRef => ({ kind: "chat", id: String(chat.id), projectId: null });
