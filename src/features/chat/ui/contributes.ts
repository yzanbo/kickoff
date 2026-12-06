// chat が拡張点に出すもの（app/renderer/registry.ts が入れる）
import { settingsItems, settingsSections } from "@/features/settings/ui";
import { trashKinds } from "@/features/trash/ui";
import { newProjectAfters, projectChats } from "@/features/projects/ui";
import { chatsForProjects, moveChatAfterNewProject } from "./projectsPort";
import { openTargets } from "@/foundation/ui/navigation/open";
import { chatTarget } from "./openTargets";
import { chatSection } from "./settings/appSettings";
import { appHosts } from "@/foundation/ui/shell/points";
import { aiOpenRequestsHost } from "./appHosts";
import { archiveCleanupItem, chatTrashKind, orphanSessionsItem, sessionTrashKind } from "./trash/trashParts";
import { keyItems } from "@/foundation/ui/commands";
import { chatCommands, chatKeys } from "./keys";

export const contributes = [
  openTargets.item(chatTarget),
  settingsSections.item(chatSection),
  appHosts.item(aiOpenRequestsHost),
  trashKinds.item(chatTrashKind),
  trashKinds.item(sessionTrashKind),
  settingsItems.item(archiveCleanupItem),
  settingsItems.item(orphanSessionsItem),
  projectChats.item(chatsForProjects),
  newProjectAfters.item(moveChatAfterNewProject),
  ...keyItems(chatKeys),
  // 子チャットを作成・名前を変更・アーカイブ（既定のキーはない。相手はいま見ているチャットで、chatPanel が決める）
  ...keyItems(chatCommands),
];
