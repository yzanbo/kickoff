// subagents が拡張点に出すもの（app/renderer/registry.ts が入れる）: 設定の「表示」の欄・その場所だけで効くキー
import { settingsItems } from "@/features/settings/ui";
import { keyItems } from "@/foundation/ui/commands";
import { subagentConfirmArchiveItem, subagentOpenItem } from "./settings/appSettings";
import { subagentsKeys } from "./keys";

export const contributes = [settingsItems.item(subagentOpenItem), settingsItems.item(subagentConfirmArchiveItem), ...keyItems(subagentsKeys)];
