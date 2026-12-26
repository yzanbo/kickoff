// AI の探すツール（palette のコア）に渡す名前の束（純粋）: ツールパネルの画面の名前（各機能の @shared/<機能>/viewNames.ts）と、
// 設定の節と欄の名前（各機能の settingsNames.ts の名前の束 …_SETTINGS_NAMES を機能の順に並べる）。AI の探すツールは点数が同じものをこの順に出すので、
// 束は持ち主が画面の並びで書き、ここもモジュールの書き出しを読まない（製品版の束ね方では、書き出しは名前の abc 順に並ぶ）。
// 画面の登録と同じ名前を読むので、登録と合うかは src/app/renderer/registry.test.ts、並びは settingsOrder.test.ts が見る
import type { PaletteNames } from "@shared/palette/names";
import { SETTINGS_SETTINGS_NAMES, type FeatureSettingsNames } from "@shared/settings/settingsNames";
import { STORAGE_SETTINGS_NAMES } from "@shared/storage/settingsNames";
import { TRASH_SETTINGS_NAMES } from "@shared/trash/settingsNames";
import { PROJECTS_SETTINGS_NAMES } from "@shared/projects/settingsNames";
import { AI_SETTINGS_NAMES } from "@shared/ai/settingsNames";
import { CHAT_SETTINGS_NAMES } from "@shared/chat/settingsNames";
import { COMPOSER_SETTINGS_NAMES } from "@shared/composer/settingsNames";
import { SNIPPETS_SETTINGS_NAMES } from "@shared/snippets/settingsNames";
import { COMPACT_SETTINGS_NAMES } from "@shared/compact/settingsNames";
import { SUBAGENTS_SETTINGS_NAMES } from "@shared/subagents/settingsNames";
import { CHILD_CHATS_SETTINGS_NAMES } from "@shared/childChats/settingsNames";
import { REMOTE_IMAGES_SETTINGS_NAMES } from "@shared/remoteImages/settingsNames";
import { PROVIDER_SWITCH_SETTINGS_NAMES } from "@shared/providerSwitch/settingsNames";
import { WORKPLACE_MOVE_SETTINGS_NAMES } from "@shared/workplaceMove/settingsNames";
import { PROJECT_TRUST_SETTINGS_NAMES } from "@shared/projectTrust/settingsNames";
import { NOTIFICATIONS_SETTINGS_NAMES } from "@shared/notifications/settingsNames";
import { CONVERSATION_SETTINGS_NAMES } from "@shared/conversation/settingsNames";
import { CHAT_LIST_SETTINGS_NAMES } from "@shared/chatList/settingsNames";
import { CHAT_PANEL_SETTINGS_NAMES } from "@shared/chatPanel/settingsNames";
import { FILES_SETTINGS_NAMES } from "@shared/files/settingsNames";
import { GITHUB_SETTINGS_NAMES } from "@shared/github/settingsNames";
import { NOTES_SETTINGS_NAMES } from "@shared/notes/settingsNames";
import { TASKS_SETTINGS_NAMES } from "@shared/tasks/settingsNames";
import { TERMINAL_SETTINGS_NAMES } from "@shared/terminal/settingsNames";
import { BROWSER_SETTINGS_NAMES } from "@shared/browser/settingsNames";
import { VOICE_SETTINGS_NAMES } from "@shared/voice/settingsNames";
import { MEETING_RECORDING_SETTINGS_NAMES } from "@shared/meetingRecording/settingsNames";
import { DEVICES_SETTINGS_NAMES } from "@shared/devices/settingsNames";
import { DIAGNOSTICS_SETTINGS_NAMES } from "@shared/diagnostics/settingsNames";
import { UPDATES_SETTINGS_NAMES } from "@shared/updates/settingsNames";
import { SIDEBAR_SETTINGS_NAMES } from "@shared/sidebar/settingsNames";
import { FILES_VIEW_NAMES } from "@shared/files/viewNames";
import { AI_CONFIG_VIEW_NAME } from "@shared/aiConfig/viewNames";
import { GIT_VIEW_NAMES } from "@shared/git/viewNames";
import { NOTES_VIEW_NAME } from "@shared/notes/viewNames";
import { TASKS_VIEW_NAME } from "@shared/tasks/viewNames";
import { DATABASE_VIEW_NAME } from "@shared/database/viewNames";
import { DOCKER_VIEW_NAME } from "@shared/docker/viewNames";
import { GITHUB_VIEW_NAMES } from "@shared/github/viewNames";
import { TRASH_VIEW_NAME } from "@shared/projects/viewNames";
import { BROWSER_VIEW_NAME } from "@shared/browser/viewNames";

/** 機能ごとの設定の名前の束（機能の順） */
const SETTINGS_NAMES: readonly FeatureSettingsNames[] = [
  SETTINGS_SETTINGS_NAMES,
  TRASH_SETTINGS_NAMES,
  STORAGE_SETTINGS_NAMES,
  PROJECTS_SETTINGS_NAMES,
  AI_SETTINGS_NAMES,
  CHAT_SETTINGS_NAMES,
  COMPOSER_SETTINGS_NAMES,
  SNIPPETS_SETTINGS_NAMES,
  COMPACT_SETTINGS_NAMES,
  SUBAGENTS_SETTINGS_NAMES,
  CHILD_CHATS_SETTINGS_NAMES,
  REMOTE_IMAGES_SETTINGS_NAMES,
  PROVIDER_SWITCH_SETTINGS_NAMES,
  WORKPLACE_MOVE_SETTINGS_NAMES,
  PROJECT_TRUST_SETTINGS_NAMES,
  NOTIFICATIONS_SETTINGS_NAMES,
  CONVERSATION_SETTINGS_NAMES,
  CHAT_LIST_SETTINGS_NAMES,
  CHAT_PANEL_SETTINGS_NAMES,
  FILES_SETTINGS_NAMES,
  GITHUB_SETTINGS_NAMES,
  NOTES_SETTINGS_NAMES,
  TASKS_SETTINGS_NAMES,
  TERMINAL_SETTINGS_NAMES,
  BROWSER_SETTINGS_NAMES,
  VOICE_SETTINGS_NAMES,
  MEETING_RECORDING_SETTINGS_NAMES,
  DEVICES_SETTINGS_NAMES,
  DIAGNOSTICS_SETTINGS_NAMES,
  UPDATES_SETTINGS_NAMES,
  SIDEBAR_SETTINGS_NAMES,
];

/** AI の探すツールに渡す名前（画面はツールバーの初めの並び） */
export const PALETTE_NAMES: PaletteNames = {
  views: [
    FILES_VIEW_NAMES.files,
    FILES_VIEW_NAMES.search,
    AI_CONFIG_VIEW_NAME,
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
  sections: SETTINGS_NAMES.flatMap((n) => n.sections),
  items: SETTINGS_NAMES.flatMap((n) => n.items),
};
