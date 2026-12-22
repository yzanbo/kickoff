// もうすぐ消えるチャットの API の呼び手（取り決めは @shared/chatExpiry/contract.ts）と、一覧の店
import { chatExpiryContract } from "@shared/chatExpiry/contract";
import type { ChatExpiryItem } from "@shared/chatExpiry/types";
import { client } from "@/foundation/ui/api/client";
import { inDesktopApp } from "@/foundation/ui/lib/desktopApp";
import { createStore } from "@/foundation/ui/store/createStore";
import { useStore } from "@/foundation/ui/store/useStore";

export const chatExpiryApi = client(chatExpiryContract);

const expiryStore = createStore<ChatExpiryItem[]>({
  load: () => chatExpiryApi("GET /api/chat-expiry"),
  reloadOn: { chat_expiry: true },
});

/** もうすぐ消えるチャット（残りの日数の少ない順。この Mac のアプリの外では読まない） */
export const useChatExpiry = () => useStore(expiryStore, { active: inDesktopApp() });
