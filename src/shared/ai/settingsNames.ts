// ai の設定の節と項目の名前と探す言葉（設定の登録・欄の文言・⌘K・AI の探すツールが読む）
import type { FeatureSettingsNames, SettingsItemName, SettingsSectionName } from "@shared/settings/settingsNames";
import { PROVIDER_IDS, PROVIDER_LABELS, type ProviderId } from "@shared/settings/types";

export const USAGE_SECTION_NAME = { scope: "app", id: "usage", label: "使用状況", words: ["しようじょうきょう", "shiyoujoukyou", "usage", "limits", "quota", "plan", "プラン", "しようりょう", "使用量"] } as const satisfies SettingsSectionName;
export const CONNECTION_SECTION_NAME = { scope: "app", id: "connection", label: "接続", words: ["せつぞく", "setsuzoku", "connection", "login", "ログイン", "cli", "account", "アカウント"] } as const satisfies SettingsSectionName;
export const AI_DEFAULTS_SECTION_NAME = { scope: "app", id: "ai", label: "AI の既定", words: ["えーあいのきてい", "きてい", "kitei", "ai", "defaults", "model", "モデル", "provider"] } as const satisfies SettingsSectionName;
export const PROJECT_AI_SECTION_NAME = { scope: "project", id: "ai", common: true, label: "AI", words: ["えーあい", "ai", "model", "モデル", "provider"] } as const satisfies SettingsSectionName;

/** 「使用状況」の節が自分で描く項目（画面の上から順） */
export const USAGE_REFRESH_ITEM_NAME = {
  scope: "app",
  section: "usage",
  id: "ai.usage.refresh",
  label: "更新",
  words: ["こうしん", "koushin", "refresh", "update", "reload", "とりなおす", "usage"],
} as const satisfies SettingsItemName;
/** AI ごとの使用枠のまとまり（名前は AI の名前。どの AI も、見られないときは理由を出すので、いつも並ぶ） */
const usageService = (provider: ProviderId, words: readonly string[]): SettingsItemName => ({
  scope: "app",
  section: "usage",
  id: `ai.usage.${provider}`,
  label: PROVIDER_LABELS[provider],
  words,
});
export const USAGE_SERVICE_ITEM_NAMES = {
  claude: usageService("claude", ["くろーどこーど", "kuroodo", "claude", "claude code", "anthropic", "しようわく", "usage"]),
  codex: usageService("codex", ["こーでっくす", "koodekkusu", "codex", "openai", "chatgpt", "しようわく", "usage"]),
  gemini: usageService("gemini", ["じぇみに", "jemini", "gemini", "antigravity", "agy", "しようわく", "usage"]),
  copilot: usageService("copilot", ["こぱいろっと", "kopairotto", "copilot", "github copilot", "しようわく", "usage"]),
  cursor: usageService("cursor", ["かーそる", "kaasoru", "cursor", "しようわく", "usage"]),
} as const satisfies Record<ProviderId, SettingsItemName>;
/** 「使用状況」の節が自分で描く項目の並び（画面の上から順。drawnSettingsItems でこの順に登録する） */
export const USAGE_DRAWN_ITEMS: readonly SettingsItemName[] = [USAGE_REFRESH_ITEM_NAME, ...PROVIDER_IDS.map((p) => USAGE_SERVICE_ITEM_NAMES[p])];

/** 「接続」の節が自分で描く項目（画面の上から順） */
export const CONNECTION_RECHECK_ITEM_NAME = {
  scope: "app",
  section: "connection",
  id: "ai.connection.recheck",
  label: "再確認",
  words: ["さいかくにん", "saikakunin", "recheck", "refresh", "reload", "たしかめなおす"],
} as const satisfies SettingsItemName;
/** AI ごとのカード（名前は AI の名前。使用状況の「接続を開く」も指して光らせる） */
const connectionCard = (provider: ProviderId, words: readonly string[]): SettingsItemName => ({
  scope: "app",
  section: "connection",
  id: `ai.connection.${provider}`,
  label: PROVIDER_LABELS[provider],
  words,
});
export const CONNECTION_CARD_ITEM_NAMES = {
  claude: connectionCard("claude", ["くろーどこーど", "kuroodo", "claude", "claude code", "anthropic"]),
  codex: connectionCard("codex", ["こーでっくす", "koodekkusu", "codex", "openai", "chatgpt"]),
  gemini: connectionCard("gemini", ["じぇみに", "jemini", "gemini", "antigravity", "agy", "google"]),
  copilot: connectionCard("copilot", ["こぱいろっと", "kopairotto", "copilot", "github copilot"]),
  cursor: connectionCard("cursor", ["かーそる", "kaasoru", "cursor"]),
} as const satisfies Record<ProviderId, SettingsItemName>;
export const GITHUB_CLI_ITEM_NAME = {
  scope: "app",
  section: "connection",
  id: "ai.connection.github",
  label: "GitHub CLI（gh）",
  words: ["ぎっとはぶ", "gittohabu", "github", "gh", "github cli"],
} as const satisfies SettingsItemName;
export const PROVIDER_AUTH_ITEM_NAME = {
  scope: "app",
  section: "connection",
  id: "ai.connection.auth",
  label: "AI のログインの仕方",
  words: ["えーあいのろぐいんのしかた", "eeainoroguinnoshikata", "ろぐいんのしかた", "roguin", "login", "api key", "apikey", "subscription", "さぶすく", "API キー", "サブスク", "えーぴーあいきー"],
} as const satisfies SettingsItemName;
/** 「接続」の節が自分で描く項目の並び（画面の上から順。drawnSettingsItems でこの順に登録する） */
export const CONNECTION_DRAWN_ITEMS: readonly SettingsItemName[] = [
  CONNECTION_RECHECK_ITEM_NAME,
  ...PROVIDER_IDS.map((p) => CONNECTION_CARD_ITEM_NAMES[p]),
  GITHUB_CLI_ITEM_NAME,
  PROVIDER_AUTH_ITEM_NAME,
];

/** 「AI の既定」の節が自分で描く項目（画面の上から順） */
export const NEW_PROJECT_PROVIDER_ITEM_NAME = {
  scope: "app",
  section: "ai",
  id: "ai.defaults.newProjectProvider",
  label: "新しいプロジェクトで使う AI",
  words: ["あたらしいぷろじぇくとでつかうえーあい", "あたらしいぷろじぇくと", "atarashii", "new project", "default provider", "provider"],
} as const satisfies SettingsItemName;
/** 自動圧縮の上限を探す言葉（上限の欄は AI の既定の中にあり、項目としては並ばないので、欄のある項目に足す） */
const AUTO_COMPACT_WORDS = ["じどうあっしゅくのじょうげん", "jidouasshuku", "自動圧縮", "auto compact", "autocompact", "compaction", "context"] as const;
/**
 * 「新しいチャット」の AI ごとのカード（名前は AI の名前）。Kickoff のチャットでいつも使える AI だけ
 * （対応予定の AI のカードは、試しに動かすときだけ出るので項目にしない）
 */
const chatDefaultsCard = (provider: ProviderId, words: readonly string[]): SettingsItemName => ({
  scope: "app",
  section: "ai",
  id: `ai.defaults.${provider}`,
  label: PROVIDER_LABELS[provider],
  words,
});
export const AI_DEFAULTS_CARD_ITEM_NAMES = {
  claude: chatDefaultsCard("claude", ["くろーどこーど", "kuroodo", "claude", "claude code", "あたらしいちゃっと", "new chat", "model", "もでる", ...AUTO_COMPACT_WORDS]),
  codex: chatDefaultsCard("codex", ["こーでっくす", "koodekkusu", "codex", "openai", "あたらしいちゃっと", "new chat", "model", "もでる", ...AUTO_COMPACT_WORDS]),
  gemini: chatDefaultsCard("gemini", ["じぇみに", "jemini", "gemini", "antigravity", "あたらしいちゃっと", "new chat", "model", "もでる", ...AUTO_COMPACT_WORDS]),
} as const satisfies Partial<Record<ProviderId, SettingsItemName>>;
export const SANDBOX_DEFAULT_ITEM_NAME = {
  scope: "app",
  section: "ai",
  id: "ai.defaults.sandbox",
  label: "コマンドのサンドボックスを使う",
  words: ["こまんどのさんどぼっくすをつかう", "さんどぼっくす", "sandobokkusu", "sandbox", "command", "せいげん", "restriction"],
} as const satisfies SettingsItemName;
export const EDIT_SCOPE_DEFAULT_ITEM_NAME = {
  scope: "app",
  section: "ai",
  id: "ai.defaults.editScope",
  label: "チャットの編集先を制限する",
  words: ["ちゃっとのへんしゅうさきをせいげんする", "へんしゅうさき", "henshuusaki", "edit scope", "write guard", "せいげん", "restriction"],
} as const satisfies SettingsItemName;
/** 「AI の既定」の節が自分で描く項目の並び（画面の上から順。drawnSettingsItems でこの順に登録する） */
export const AI_DEFAULTS_DRAWN_ITEMS: readonly SettingsItemName[] = [
  NEW_PROJECT_PROVIDER_ITEM_NAME,
  ...Object.values(AI_DEFAULTS_CARD_ITEM_NAMES),
  SANDBOX_DEFAULT_ITEM_NAME,
  EDIT_SCOPE_DEFAULT_ITEM_NAME,
];

/** プロジェクトの設定の「AI」の節が自分で描く項目（画面の上から順。どちらも共通の設定にも出す） */
export const PROJECT_PROVIDER_ITEM_NAME = {
  scope: "project",
  section: "ai",
  id: "ai.project.provider",
  common: true,
  label: "使う AI",
  words: ["つかうえーあい", "tsukau", "provider", "ぷろばいだー", "choose ai", "えーあいをえらぶ"],
} as const satisfies SettingsItemName;
/** 使う AI の新しいチャットの既定（見出しは「<使う AI の名前> の既定」で AI によって変わるので、名前は AI の名前の所を「AI」と書く） */
export const PROJECT_AI_DEFAULTS_ITEM_NAME = {
  scope: "project",
  section: "ai",
  id: "ai.project.defaults",
  common: true,
  label: "AI の既定",
  words: ["えーあいのきてい", "きてい", "kitei", "defaults", "model", "もでる", "effort", "permission mode", ...AUTO_COMPACT_WORDS],
} as const satisfies SettingsItemName;
/** プロジェクトの設定の「AI」の節が自分で描く項目の並び（画面の上から順。drawnSettingsItems でこの順に登録する） */
export const PROJECT_AI_DRAWN_ITEMS: readonly SettingsItemName[] = [PROJECT_PROVIDER_ITEM_NAME, PROJECT_AI_DEFAULTS_ITEM_NAME];

/** ai の設定の名前の束（画面の並び） */
export const AI_SETTINGS_NAMES: FeatureSettingsNames = {
  sections: [USAGE_SECTION_NAME, CONNECTION_SECTION_NAME, AI_DEFAULTS_SECTION_NAME, PROJECT_AI_SECTION_NAME],
  items: [...USAGE_DRAWN_ITEMS, ...CONNECTION_DRAWN_ITEMS, ...AI_DEFAULTS_DRAWN_ITEMS, ...PROJECT_AI_DRAWN_ITEMS],
};
