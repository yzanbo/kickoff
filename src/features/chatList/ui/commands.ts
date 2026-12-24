// chatList のコマンド: ⇧⌘A 作業中・回答待ち・未読・失敗の一覧（⌘K にも出す）
import { Activity } from "lucide-react";
import { commands } from "@/foundation/ui/commands";
import { openActiveChats } from "./activeChats/openActiveChats";

/** 別ウィンドウで押したら、本体のウィンドウを前に出して開く（文を選んでいても、Mac のサービスに渡さない） */
export const activeChatsCommand = commands.item({
  id: "chatList.activeChats",
  title: "作業中・回答待ち・未読・失敗の一覧",
  group: "操作",
  icon: Activity,
  keywords: "さぎょうちゅうかいとうまちみどくしっぱいのいちらん sagyouchuukaitoumachimidokushippainoichiran さぎょうちゅう sagyouchuu かいとうまち kaitoumachi みどく midoku しっぱい shippai いちらん ichiran active working waiting unread failed",
  keys: "mod+shift+a",
  // 別ウィンドウでは、そのウィンドウの上に開く
  windows: "both",
  overDialog: true,
  run: () => openActiveChats({}),
});
