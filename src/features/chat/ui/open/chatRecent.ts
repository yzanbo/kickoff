// ⌘K の「最近開いたもの」でチャットを指すもの（⌘K の行・チャットの画面・開く受け手で同じものを作る）
import type { RecentRef } from "@/features/palette/ui";

export const chatRecent = (chat: { id: number; project_id: number }): RecentRef => ({ kind: "chat", id: String(chat.id), projectId: chat.project_id });
