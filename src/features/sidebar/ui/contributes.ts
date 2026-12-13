// sidebar が拡張点に出すもの（app/renderer/registry.ts が入れる）: サイドバーの別ウィンドウ・コマンド・その場所だけで効くキー（チャットの行を移る）・設定の節「サイドバー」と「表示」の欄
import { settingsItems, settingsSections } from "@/features/settings/ui";
import { keyItems } from "@/foundation/ui/commands";
import { popoutKinds } from "@/foundation/ui/navigation/popout";
import { sidebarPopout } from "./popoutKinds";
import { sidebarCommands } from "./commands";
import { sidebarKeys } from "./keys";
import { navRowsItem, sidebarItems, sidebarSection } from "./settings/appSettings";

export const contributes = [popoutKinds.item(sidebarPopout), ...sidebarCommands, ...keyItems(sidebarKeys), settingsSections.item(sidebarSection), ...sidebarItems.map((i) => settingsItems.item(i)), settingsItems.item(navRowsItem)];
