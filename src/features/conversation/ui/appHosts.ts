// conversation がアプリの根に置く物: 会話の文字の大きさ（<html> の CSS 変数）・回答待ちのカードの書きかけの片付け・チャットの中の文言の全文検索のパネル
import type { AppHost } from "@/foundation/ui/shell/points";
import { useApplyChatFontSize } from "./display/chatFontSize";
import { ContentSearchDialog } from "./search/ContentSearchDialog";
import { useApprovalDraftCleanup } from "./approvals/useApprovalDraftCleanup";

export const conversationHosts: AppHost[] = [
  { id: "chatFontSize", windows: "both", useEffect: useApplyChatFontSize },
  { id: "approvalDrafts", windows: "main", useEffect: useApprovalDraftCleanup },
  { id: "contentSearch", windows: "main", order: 260, dialog: { id: "contentSearch", Dialog: ContentSearchDialog } },
];
