// queue が拡張点に出すもの（app/renderer/registry.ts が入れる）: 起動したときの再開の確かめ（ステータスバーのチップとアプリの根のダイアログ）・送信待ちのキー
import { keyItems } from "@/foundation/ui/commands";
import { appHosts, statusBarItems } from "@/foundation/ui/shell/points";
import { restartResumeStatusBarItem } from "./statusBarItems";
import { queueDraftCleanupHost, restartResumeHost } from "./appHosts";
import { queueKeys } from "./keys";

export const contributes = [statusBarItems.item(restartResumeStatusBarItem), appHosts.item(restartResumeHost), appHosts.item(queueDraftCleanupHost), ...keyItems(queueKeys)];
