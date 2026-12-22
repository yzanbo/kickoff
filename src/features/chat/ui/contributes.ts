// chat が拡張点に出すもの（app/renderer/registry.ts が入れる）
import { settingsItems, settingsSections } from "@/features/settings/ui";
import { trashKinds } from "@/features/trash/ui";
import { newProjectAfters, projectChats } from "@/features/projects/ui";
import { chatsForProjects, moveChatAfterNewProject } from "./projectsPort";
import { openTargets } from "@/foundation/ui/navigation/open";
import { chatTarget } from "./openTargets";
import { chatItems, chatSection } from "./settings/appSettings";
import { appHosts } from "@/foundation/ui/shell/points";
import { aiOpenRequestsHost, chatSelectionHosts } from "./appHosts";
import { chatDraftCleanupHost } from "./chatDrafts";
import { chatTrashKind, cleanupTroublesItem, orphanSessionsItem, sessionTrashKind } from "./trash/trashParts";
import { keyItems } from "@/foundation/ui/commands";
import { chatKeys } from "./keys";
import { chatCommands } from "./chatCommands";
import { aiToolViewItems, trashAiItem } from "./open/aiToolViewItems";

export const contributes = [
  openTargets.item(chatTarget),
  settingsSections.item(chatSection),
  ...chatItems.map((i) => settingsItems.item(i)),
  appHosts.item(aiOpenRequestsHost),
  appHosts.item(chatDraftCleanupHost),
  ...chatSelectionHosts.map((h) => appHosts.item(h)),
  // AI の open_tool_view で開くゴミ箱の行（ゴミ箱の画面は chat より下の projects が出すので、chat が登録する）
  aiToolViewItems.item(trashAiItem),
  trashKinds.item(chatTrashKind),
  trashKinds.item(sessionTrashKind),
  settingsItems.item(cleanupTroublesItem),
  settingsItems.item(orphanSessionsItem),
  projectChats.item(chatsForProjects),
  newProjectAfters.item(moveChatAfterNewProject),
  ...keyItems(chatKeys),
  // 子チャットを作成・名前を変更・アーカイブ（既定のキーはない。⌘K にも出す。相手はいま見ているチャットで、chatPanel が shownChatSources で決める）
  ...keyItems(chatCommands),
];
