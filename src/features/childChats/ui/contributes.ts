// 子チャットの画面が拡張点に出すもの（app/renderer/registry.ts が入れる）: 「AI に渡す」の「新しい子チャットで聞く」・その場所だけで効くキー
import { settingsItems } from "@/features/settings/ui";
import { handOffTargets } from "@/features/attachments/ui";
import { childChatHandOff } from "./handOffTarget";
import { childChatsDisplayItems } from "./settings/appSettings";
import { appHosts } from "@/foundation/ui/shell/points";
import { childChatsHosts } from "./appHosts";
import { keyItems } from "@/foundation/ui/commands";
import { childChatsKeys } from "./keys";

export const contributes = [handOffTargets.item(childChatHandOff), ...childChatsDisplayItems.map((i) => settingsItems.item(i)), ...childChatsHosts.map((h) => appHosts.item(h)), ...keyItems(childChatsKeys)];
