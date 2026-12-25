// subagents が拡張点に出すもの（app/renderer/registry.ts が入れる）: 設定の「表示」の欄・その場所だけで効くキー・消えたチャットの書きかけの片付け
import { chatDrafts } from "@/features/chat/ui";
import { settingsItems } from "@/features/settings/ui";
import { keyItems } from "@/foundation/ui/commands";
import { subagentConfirmArchiveItem, subagentOpenItem } from "./settings/appSettings";
import { subagentsKeys } from "./keys";
import { tellDraftOwner } from "./tellDraft";

export const contributes = [settingsItems.item(subagentOpenItem), settingsItems.item(subagentConfirmArchiveItem), ...keyItems(subagentsKeys), chatDrafts.item(tellDraftOwner)];
