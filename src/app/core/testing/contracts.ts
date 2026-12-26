// テストの呼び手（testClient）に渡す、全部の機能の HTTP の取り決めを 1 つにした表（機能の並びの順）。テストからだけ使う
import { serverContract } from "@shared/foundation/serverContract";
import { shortcutsContract } from "@shared/settings/contract";
import { storageContract } from "@shared/storage/contract";
import { trashContract, orphanSessionsContract, sessionCleanupContract } from "@shared/trash/contract";
import { projectContract } from "@shared/projects/contract";
import { projectGroupContract } from "@shared/projects/groupContract";
import { groupContract } from "@shared/groups/contract";
import { aiAskContract, aiDefaultsContract, usageContract } from "@shared/ai/contract";
import { chatContract, approvalContract, chatTurnContract, chatQueueContract } from "@shared/chat/contract";
import { snippetContract } from "@shared/snippets/contract";
import { compactContract } from "@shared/compact/contract";
import { childChatContract } from "@shared/childChats/contract";
import { noteImagesContract, chatImagesContract } from "@shared/remoteImages/contract";
import { providerSwitchContract } from "@shared/providerSwitch/contract";
import { workplaceMoveContract } from "@shared/workplaceMove/contract";
import { queueContract } from "@shared/queue/contract";
import { projectTrustContract } from "@shared/projectTrust/contract";
import { userViewContract } from "@shared/userView/contract";
import { chatExpiryContract } from "@shared/chatExpiry/contract";
import { notificationsContract } from "@shared/notifications/contract";
import { filesContract } from "@shared/files/contract";
import { aiConfigContract } from "@shared/aiConfig/contract";
import { gitContract } from "@shared/git/contract";
import { allDockerContract, dockerContract } from "@shared/docker/contract";
import { allChangesContract, worktreeCleanupsContract, worktreePrsContract, worktreesContract } from "@shared/worktrees/contract";
import { githubMineContract, githubPrContract } from "@shared/github/contract";
import { notesContract } from "@shared/notes/contract";
import { taskContract, taskWaitsContract } from "@shared/tasks/contract";
import { databaseContract } from "@shared/database/contract";
import { terminalContract } from "@shared/terminal/contract";
import { portsContract } from "@shared/ports/contract";
import { voiceContract } from "@shared/voice/contract";
import { meetingRecordingContract } from "@shared/meetingRecording/contract";
import { dbBackupContract } from "@shared/dbBackup/contract";
import { folderMoveContract } from "@shared/folderMove/contract";
import { devicesContract } from "@shared/devices/contract";

export const ALL_CONTRACTS = {
  ...serverContract,
  ...shortcutsContract,
  ...storageContract,
  ...trashContract,
  ...orphanSessionsContract,
  ...sessionCleanupContract,
  ...projectContract,
  ...projectGroupContract,
  ...groupContract,
  ...aiDefaultsContract,
  ...usageContract,
  ...aiAskContract,
  ...chatContract,
  ...approvalContract,
  ...chatTurnContract,
  ...chatQueueContract,
  ...snippetContract,
  ...compactContract,
  ...childChatContract,
  ...chatImagesContract,
  ...noteImagesContract,
  ...providerSwitchContract,
  ...workplaceMoveContract,
  ...queueContract,
  ...projectTrustContract,
  ...userViewContract,
  ...notificationsContract,
  ...chatExpiryContract,
  ...filesContract,
  ...aiConfigContract,
  ...gitContract,
  ...dockerContract,
  ...allDockerContract,
  ...worktreesContract,
  ...worktreePrsContract,
  ...allChangesContract,
  ...worktreeCleanupsContract,
  ...githubPrContract,
  ...githubMineContract,
  ...notesContract,
  ...taskContract,
  ...taskWaitsContract,
  ...databaseContract,
  ...terminalContract,
  ...portsContract,
  ...voiceContract,
  ...meetingRecordingContract,
  ...devicesContract,
  ...dbBackupContract,
  ...folderMoveContract,
} as const;
