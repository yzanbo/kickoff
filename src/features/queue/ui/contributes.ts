// queue が拡張点に出すもの（app/renderer/registry.ts が入れる）: 起動したときの再開の確かめ（ステータスバーのチップとアプリの根のダイアログ）・送信待ちのキー
import { chatDrafts } from "@/features/chat/ui";
import { keyItems } from "@/foundation/ui/commands";
import { appHosts, statusBarItems } from "@/foundation/ui/shell/points";
import { restartResumeStatusBarItem } from "./statusBarItems";
import { restartResumeHost } from "./appHosts";
import { queueKeys } from "./keys";
import { writeQueuedEdits } from "./queuedEditDrafts";
import { storage } from "./storage";
import { NO_QUEUED_EDITS } from "./storedQueuedEdits";

export const contributes = [
  statusBarItems.item(restartResumeStatusBarItem),
  appHosts.item(restartResumeHost),
  ...keyItems(queueKeys),
  // 送信待ちの書き直し
  chatDrafts.item({ id: "queue", families: [storage.settings.queuedEdits], forget: (chatId) => writeQueuedEdits(chatId, () => NO_QUEUED_EDITS) }),
];
