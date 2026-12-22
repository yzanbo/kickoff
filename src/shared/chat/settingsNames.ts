// chat の設定の節と項目の名前と探す言葉（設定の登録・欄の文言・⌘K・AI の探すツールが読む）
import type { FeatureSettingsNames, SettingsItemName, SettingsSectionName } from "@shared/settings/settingsNames";
import { AI_WRITE_SETTING_LABELS } from "./aiWritePolicy";

export const CHATS_SECTION_NAME = { scope: "app", id: "chats", label: "チャット", words: ["chatto", "chat", "chats", "archive"] } as const satisfies SettingsSectionName;
/** アプリの設定の「ゴミ箱と整理」の欄 */
export const ARCHIVE_CLEANUP_ITEM_NAME = { scope: "app", section: "trash", id: "chat-archive-cleanup", label: "アーカイブ済みのチャットを整理", words: ["あーかいぶずみのちゃっとをせいり", "せいり", "seiri", "archive", "archived", "cleanup"] } as const satisfies SettingsItemName;
/** アプリの設定の「ゴミ箱と整理」の欄 */
export const ORPHAN_SESSIONS_ITEM_NAME = { scope: "app", section: "trash", id: "chat-orphan-sessions", label: "どのチャットも使っていない会話記録", words: ["どのちゃっともつかっていないかいわきろく", "かいわきろく", "kaiwakiroku", "session", "sessions", "orphan"] } as const satisfies SettingsItemName;
/** アプリの設定の「ゴミ箱と整理」の欄（片付けが止まっているときだけ中身が出る） */
export const SESSION_CLEANUP_ITEM_NAME = { scope: "app", section: "trash", id: "chat-session-cleanup", label: "片付けられていない AI の会話", words: ["かたづけられていないえーあいのかいわ", "かたづけ", "katazuke", "session", "cleanup", "codex", "gemini"] } as const satisfies SettingsItemName;

/** 「チャット」の節が自分で描く項目（画面の上から順。「チャットを削除する前に確かめる」の下に providerSwitch の「AI を切り替える前に確かめる」・workplaceMove の「作業場所を移す前に確かめる」が入る） */
export const READ_TIMING_ITEM_NAME = {
  scope: "app",
  section: "chats",
  id: "chat.readTiming",
  label: "既読にするタイミング",
  words: ["きどくにするたいみんぐ", "きどく", "kidoku", "read", "mark as read", "unread", "みどく", "timing"],
} as const satisfies SettingsItemName;
export const AUTO_ARCHIVE_ITEM_NAME = {
  scope: "app",
  section: "chats",
  id: "chat.autoArchive",
  label: "完了したチャットを自動でアーカイブ",
  words: ["かんりょうしたちゃっとをじどうであーかいぶ", "じどうであーかいぶ", "jidou", "auto archive", "archive", "days"],
} as const satisfies SettingsItemName;
export const AUTO_RESUME_ITEM_NAME = {
  scope: "app",
  section: "chats",
  id: "chat.autoResume",
  label: "通信が切れて止まったら、つながったときに自動で再開する",
  words: ["つうしんがきれてとまったらつながったときにじどうでさいかいする", "じどうでさいかい", "saikai", "auto resume", "reconnect", "offline", "おふらいん", "wifi"],
} as const satisfies SettingsItemName;
export const CLOSE_ACTION_ITEM_NAME = {
  scope: "app",
  section: "chats",
  id: "chat.closeAction",
  label: "チャットの ✕ を押したとき",
  words: ["ちゃっとのばつをおしたとき", "ばつ", "batsu", "close", "close tab", "とじる", "tojiru"],
} as const satisfies SettingsItemName;
export const CONFIRM_ARCHIVE_ITEM_NAME = {
  scope: "app",
  section: "chats",
  id: "chat.confirmArchive",
  label: "チャットをアーカイブする前に確かめる",
  words: ["ちゃっとをあーかいぶするまえにたしかめる", "たしかめる", "tashikameru", "confirm", "archive", "あーかいぶ"],
} as const satisfies SettingsItemName;
export const CONFIRM_RESTORE_ITEM_NAME = {
  scope: "app",
  section: "chats",
  id: "chat.confirmRestore",
  label: "チャットをアーカイブから戻す前に確かめる",
  words: ["ちゃっとをあーかいぶからもどすまえにたしかめる", "もどす", "modosu", "confirm", "restore", "unarchive"],
} as const satisfies SettingsItemName;
export const CONFIRM_DELETE_ITEM_NAME = {
  scope: "app",
  section: "chats",
  id: "chat.confirmDelete",
  label: "チャットを削除する前に確かめる",
  words: ["ちゃっとをさくじょするまえにたしかめる", "さくじょ", "sakujo", "confirm", "delete", "remove"],
} as const satisfies SettingsItemName;
export const BUSY_WORKPLACE_ITEM_NAME = {
  scope: "app",
  section: "chats",
  id: "chat.busyWorkplace",
  label: "ほかのチャットが作業中の作業場所で、新しいチャットを始めるとき",
  words: ["ほかのちゃっとがさぎょうちゅうのさぎょうばしょであたらしいちゃっとをはじめるとき", "さぎょうちゅう", "さぎょうばしょ", "sagyoubasho", "busy", "workplace", "worktree", "わーくつりー"],
} as const satisfies SettingsItemName;
/** ここから 2 つは、承認カード・断る文も同じ呼び名で設定を指すので、呼び名を AI_WRITE_SETTING_LABELS から読む */
export const AI_CREATE_CHAT_ITEM_NAME = {
  scope: "app",
  section: "chats",
  id: "chat.aiCreateChat",
  label: AI_WRITE_SETTING_LABELS.ai_create_chat,
  words: ["えーあいがちゃっとをつくるとき", "ちゃっとをつくる", "tsukuru", "create chat", "child chat", "こちゃっと", "approval"],
} as const satisfies SettingsItemName;
export const AI_WRITE_OTHER_PROJECTS_ITEM_NAME = {
  scope: "app",
  section: "chats",
  id: "chat.aiWriteOtherProjects",
  label: AI_WRITE_SETTING_LABELS.ai_write_other_projects,
  words: ["きょうつうのちゃっとがほかのぷろじぇくとにかくとき", "きょうつう", "kyoutsuu", "common chat", "other projects", "write", "approval"],
} as const satisfies SettingsItemName;
/** 「チャット」の節が自分で描く項目の並び（画面の上から順。drawnSettingsItems でこの順に登録する） */
export const CHATS_DRAWN_ITEMS: readonly SettingsItemName[] = [
  READ_TIMING_ITEM_NAME,
  AUTO_ARCHIVE_ITEM_NAME,
  AUTO_RESUME_ITEM_NAME,
  CLOSE_ACTION_ITEM_NAME,
  CONFIRM_ARCHIVE_ITEM_NAME,
  CONFIRM_RESTORE_ITEM_NAME,
  CONFIRM_DELETE_ITEM_NAME,
  BUSY_WORKPLACE_ITEM_NAME,
  AI_CREATE_CHAT_ITEM_NAME,
  AI_WRITE_OTHER_PROJECTS_ITEM_NAME,
];

/** chat の設定の名前の束（画面の並び） */
export const CHAT_SETTINGS_NAMES: FeatureSettingsNames = {
  sections: [CHATS_SECTION_NAME],
  items: [...CHATS_DRAWN_ITEMS, SESSION_CLEANUP_ITEM_NAME, ARCHIVE_CLEANUP_ITEM_NAME, ORPHAN_SESSIONS_ITEM_NAME],
};
