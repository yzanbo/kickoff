// conversation が拡張点に出すもの（app/renderer/registry.ts が入れる）: ⌥⌘T チャットの見出しの行の表示・非表示・⌘K のチャット内の文言・チャットの画面と承認と質問の欄のその場所だけで効くキー
import { chatDrafts } from "@/features/chat/ui";
import { settingsItems } from "@/features/settings/ui";
import { keyItems } from "@/foundation/ui/commands";
import { headerRowCommand } from "./commands";
import { paletteSources } from "@/features/palette/ui";
import { messagePaletteSource } from "./search/paletteSources";
import { conversationDisplayItems } from "./settings/appSettings";
import { appHosts } from "@/foundation/ui/shell/points";
import { conversationHosts } from "./appHosts";
import { chatDraftOwner } from "./chatDraftOwner";
import { conversationKeys } from "./keys";

export const contributes = [
  paletteSources.item(messagePaletteSource),
  headerRowCommand,
  // 設定の「表示」の欄
  ...conversationDisplayItems.map((i) => settingsItems.item(i)),
  // アプリの根に置く物
  ...conversationHosts.map((h) => appHosts.item(h)),
  ...keyItems(conversationKeys),
  chatDrafts.item(chatDraftOwner),
];
