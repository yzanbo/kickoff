// sidebar が拡張点に出すもの（app/renderer/registry.ts が入れる）: サイドバーの別ウィンドウ・コマンド・設定の節「サイドバー」と「表示」の欄
import { settingsItems, settingsSections } from "@/features/settings/ui";
import { popoutKinds } from "@/foundation/ui/navigation/popout";
import { sidebarPopout } from "./popoutKinds";
import { sidebarCommands } from "./commands";
import { allViewsItem, sidebarSection } from "./settings/appSettings";

export const contributes = [popoutKinds.item(sidebarPopout), ...sidebarCommands, settingsSections.item(sidebarSection), settingsItems.item(allViewsItem)];
