// AI の探すツール（palette のコア）に渡す名前の束（純粋）: ツールパネルの画面の名前と、設定の節と欄の名前（各機能の @shared/<機能>/viewNames.ts・settingsNames.ts を機能の順に並べる）。
// 画面の登録と同じ名前を読むので、登録と合うかは src/app/renderer/registry.test.ts が見る
import type { PaletteNames } from "@shared/palette/names";
import { settingsNamesIn } from "@shared/settings/settingsNames";
import * as settingsSettings from "@shared/settings/settingsNames";
import * as trashSettings from "@shared/trash/settingsNames";
import * as projectsSettings from "@shared/projects/settingsNames";
import * as aiSettings from "@shared/ai/settingsNames";
import * as chatSettings from "@shared/chat/settingsNames";
import * as composerSettings from "@shared/composer/settingsNames";
import * as snippetsSettings from "@shared/snippets/settingsNames";
import * as compactSettings from "@shared/compact/settingsNames";
import * as subagentsSettings from "@shared/subagents/settingsNames";
import * as childChatsSettings from "@shared/childChats/settingsNames";
import * as remoteImagesSettings from "@shared/remoteImages/settingsNames";
import * as projectTrustSettings from "@shared/projectTrust/settingsNames";
import * as notificationsSettings from "@shared/notifications/settingsNames";
import * as conversationSettings from "@shared/conversation/settingsNames";
import * as chatListSettings from "@shared/chatList/settingsNames";
import * as chatPanelSettings from "@shared/chatPanel/settingsNames";
import * as githubSettings from "@shared/github/settingsNames";
import * as notesSettings from "@shared/notes/settingsNames";
import * as tasksSettings from "@shared/tasks/settingsNames";
import * as terminalSettings from "@shared/terminal/settingsNames";
import * as browserSettings from "@shared/browser/settingsNames";
import * as voiceSettings from "@shared/voice/settingsNames";
import * as devicesSettings from "@shared/devices/settingsNames";
import * as diagnosticsSettings from "@shared/diagnostics/settingsNames";
import * as updatesSettings from "@shared/updates/settingsNames";
import * as sidebarSettings from "@shared/sidebar/settingsNames";
import { FILES_VIEW_NAMES } from "@shared/files/viewNames";
import { GIT_VIEW_NAMES } from "@shared/git/viewNames";
import { NOTES_VIEW_NAME } from "@shared/notes/viewNames";
import { TASKS_VIEW_NAME } from "@shared/tasks/viewNames";
import { DATABASE_VIEW_NAME } from "@shared/database/viewNames";
import { DOCKER_VIEW_NAME } from "@shared/docker/viewNames";
import { GITHUB_VIEW_NAMES } from "@shared/github/viewNames";
import { TRASH_VIEW_NAME } from "@shared/projects/viewNames";
import { BROWSER_VIEW_NAME } from "@shared/browser/viewNames";

/** 設定の名前のモジュール（機能の順） */
const SETTINGS_NAME_MODULES: readonly Record<string, unknown>[] = [
  settingsSettings,
  trashSettings,
  projectsSettings,
  aiSettings,
  chatSettings,
  composerSettings,
  snippetsSettings,
  compactSettings,
  subagentsSettings,
  childChatsSettings,
  remoteImagesSettings,
  projectTrustSettings,
  notificationsSettings,
  conversationSettings,
  chatListSettings,
  chatPanelSettings,
  githubSettings,
  notesSettings,
  tasksSettings,
  terminalSettings,
  browserSettings,
  voiceSettings,
  devicesSettings,
  diagnosticsSettings,
  updatesSettings,
  sidebarSettings,
];

/** AI の探すツールに渡す名前（画面はツールバーの初めの並び） */
export const PALETTE_NAMES: PaletteNames = {
  views: [
    FILES_VIEW_NAMES.files,
    FILES_VIEW_NAMES.search,
    GIT_VIEW_NAMES.changes,
    GIT_VIEW_NAMES.history,
    NOTES_VIEW_NAME,
    TASKS_VIEW_NAME,
    DATABASE_VIEW_NAME,
    DOCKER_VIEW_NAME,
    GITHUB_VIEW_NAMES.github,
    GITHUB_VIEW_NAMES.ci,
    TRASH_VIEW_NAME,
    BROWSER_VIEW_NAME,
  ],
  ...settingsNamesIn(SETTINGS_NAME_MODULES),
};
