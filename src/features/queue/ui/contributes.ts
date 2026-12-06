// queue が拡張点に出すもの（app/renderer/registry.ts が入れる）: 起動したときの再開の確かめ（下の帯のチップとアプリの根のダイアログ）・送信待ちのキー
import { keyItems } from "@/foundation/ui/commands";
import { appHosts, footerItems } from "@/foundation/ui/shell/points";
import { restartResumeFooterItem } from "./footerItems";
import { queueDraftCleanupHost, restartResumeHost } from "./appHosts";
import { queueKeys } from "./keys";

export const contributes = [footerItems.item(restartResumeFooterItem), appHosts.item(restartResumeHost), appHosts.item(queueDraftCleanupHost), ...keyItems(queueKeys)];
