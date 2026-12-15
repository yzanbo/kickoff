// providerSwitch が拡張点に出すもの（app/renderer/registry.ts が入れる）: 設定の「チャット」の欄
import { settingsItems } from "@/features/settings/ui";
import { providerSwitchConfirmItem } from "./settings/appSettings";

export const contributes = [settingsItems.item(providerSwitchConfirmItem)];
