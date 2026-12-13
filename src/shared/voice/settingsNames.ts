// voice の設定の節と項目の名前と探す言葉（設定の登録・欄の文言・⌘K・AI の探すツールが読む）
import type { FeatureSettingsNames, SettingsItemName, SettingsSectionName } from "@shared/settings/settingsNames";

export const VOICE_SECTION_NAME = { scope: "app", id: "voice", label: "音声入力", words: ["おんせいにゅうりょく", "onseinyuuryoku", "voice", "dictation", "speech", "mic", "マイク"] } as const satisfies SettingsSectionName;

/** 「音声入力」の節が自分で描く項目（画面の上から順。準備の 3 つは、選んでいる文字起こしの方法の 1 つだけが出る） */
export const VOICE_ENABLED_ITEM_NAME = {
  scope: "app",
  section: "voice",
  id: "voice.enabled",
  label: "チャット欄で音声入力を使う",
  words: ["ちゃっとらんでおんせいにゅうりょくをつかう", "おんせいにゅうりょく", "onseinyuuryoku", "voice input", "dictation", "enable", "mic", "まいく"],
} as const satisfies SettingsItemName;
export const VOICE_PROVIDER_ITEM_NAME = {
  scope: "app",
  section: "voice",
  id: "voice.provider",
  label: "文字起こしの方法",
  words: ["もじおこしのほうほう", "もじおこし", "mojiokoshi", "transcription", "speech to text", "whisper", "provider"],
} as const satisfies SettingsItemName;
export const VOICE_LANGUAGE_ITEM_NAME = {
  scope: "app",
  section: "voice",
  id: "voice.language",
  label: "話す言語",
  words: ["はなすげんご", "げんご", "gengo", "language", "spoken language", "にほんご", "english"],
} as const satisfies SettingsItemName;
export const VOICE_LOCAL_SETUP_ITEM_NAME = {
  scope: "app",
  section: "voice",
  id: "voice.localSetup",
  label: "この Mac の準備",
  words: ["このまっくのじゅんび", "じゅんび", "junbi", "local", "whisper", "ffmpeg", "model download", "もでる"],
} as const satisfies SettingsItemName;
export const VOICE_MACOS_SETUP_ITEM_NAME = {
  scope: "app",
  section: "voice",
  id: "voice.macosSetup",
  label: "macOS の音声認識の準備",
  words: ["まっくおーえすのおんせいにんしきのじゅんび", "おんせいにんしき", "onseininshiki", "macos", "speech recognition", "apple", "じゅんび"],
} as const satisfies SettingsItemName;
export const VOICE_OPENAI_SETUP_ITEM_NAME = {
  scope: "app",
  section: "voice",
  id: "voice.openaiSetup",
  label: "OpenAI の準備",
  words: ["おーぷんえーあいのじゅんび", "じゅんび", "junbi", "openai", "api key", "えーぴーあいきー", "base url", "model"],
} as const satisfies SettingsItemName;
export const VOICE_SPEECH_ITEM_NAME = {
  scope: "app",
  section: "voice",
  id: "voice.speech",
  label: "読み上げ（音声モード）",
  words: ["よみあげおんせいもーど", "よみあげ", "yomiage", "voice mode", "text to speech", "tts", "こえ", "はやさ"],
} as const satisfies SettingsItemName;
/** 「音声入力」の節が自分で描く項目の並び（画面の上から順。drawnSettingsItems でこの順に登録する） */
export const VOICE_DRAWN_ITEMS: readonly SettingsItemName[] = [
  VOICE_ENABLED_ITEM_NAME,
  VOICE_PROVIDER_ITEM_NAME,
  VOICE_LANGUAGE_ITEM_NAME,
  VOICE_LOCAL_SETUP_ITEM_NAME,
  VOICE_MACOS_SETUP_ITEM_NAME,
  VOICE_OPENAI_SETUP_ITEM_NAME,
  VOICE_SPEECH_ITEM_NAME,
];

/** voice の設定の名前の束（画面の並び） */
export const VOICE_SETTINGS_NAMES: FeatureSettingsNames = {
  sections: [VOICE_SECTION_NAME],
  items: [...VOICE_DRAWN_ITEMS],
};
