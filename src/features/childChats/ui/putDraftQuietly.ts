// 自分で押したのではない受け渡し（AI の add_draft・書けたまとめの自動の渡し）で、チャットの下書きに文を入れる。
// 「子チャットから渡した」のチップ（handBackFrom）は子チャットの持ち物なので、入れる関数もここ
import type { HandoffFrom } from "@shared/chat/chatEvent";
import type { Chat } from "@shared/chat/types";
import { writeSetting } from "@/foundation/ui/storage";
import { showToast } from "@/foundation/ui/kit/toast";
import { openChat } from "@/features/chat/ui";
import { appendToDraft } from "@/features/composer/ui";
import { storage } from "./storage";

/**
 * そのチャットの下書きの後ろに空行を挟んで足し、from があれば出どころのチップ「子チャット『…』から」も付ける。
 * 自分で押したのではないので、画面は移さず、入力欄にピントも移さない（入れたことは message で知らせ、open が分かれば［開く］を添える）
 */
export function putDraftQuietly(chatId: number, text: string, { from, message, open }: { from: HandoffFrom | null; message: string; open: Pick<Chat, "id" | "project_id" | "title"> | undefined }) {
  if (from) writeSetting(storage.settings.handBackFrom(chatId), from);
  appendToDraft(chatId, text, [], { focus: false, notify: false });
  showToast(message, open ? { label: "開く", run: () => openChat(open) } : undefined);
}
