// 会話の欄が残すチャットごとの書きかけ（回答待ちのカード・新しい子チャット・送った発言の書き直し）。チャットが消えたら chat が forget を呼ぶ
import type { ChatDraftOwner } from "@/features/chat/ui";
import { clearStoredIds } from "@/foundation/ui/storage";
import { forgetChatApprovalDrafts } from "./approvals/approvalDraftStore";
import { isBubbleEditOf } from "./messages/bubbleEditKeys";
import { forgetNewChildDraft } from "./screens/newChildDraft";
import { storage } from "./storage";

const { approvalDraft, newChildDraft, newChildAttachments, newChildChoice, bubbleEdit } = storage.settings;

export const chatDraftOwner: ChatDraftOwner = {
  id: "conversation",
  families: [approvalDraft, newChildDraft, newChildAttachments, newChildChoice, bubbleEdit],
  forget: (chatId) => {
    forgetChatApprovalDrafts(chatId);
    forgetNewChildDraft(chatId);
    clearStoredIds(bubbleEdit, (key) => isBubbleEditOf(key, chatId));
  },
};
