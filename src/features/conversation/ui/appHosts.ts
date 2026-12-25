// conversation がアプリの根に置く物: 会話の文字の大きさ（<html> の CSS 変数）・書きかけ（回答待ちのカード・新しい子チャット）の片付け・チャットの中の文言の全文検索のパネル
import type { AppHost } from "@/foundation/ui/shell/points";
import { startApprovalDraftCleanup } from "./approvalDraftCleanup";
import { useApplyChatFontSize } from "./display/chatFontSize";
import { ContentSearchDialog } from "./search/ContentSearchDialog";

export const conversationHosts: AppHost[] = [
  { id: "chatFontSize", windows: "both", useEffect: useApplyChatFontSize },
  { id: "drafts", windows: "main", start: startApprovalDraftCleanup },
  // 別ウィンドウでは、そのウィンドウの上に開く
  { id: "contentSearch", windows: "both", order: 260, dialog: { id: "contentSearch", Dialog: ContentSearchDialog } },
];
