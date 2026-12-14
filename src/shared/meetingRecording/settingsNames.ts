// meetingRecording の設定の節と項目の名前と探す言葉（設定の登録・欄の文言・⌘K・AI の探すツールが読む）
import type { FeatureSettingsNames, SettingsItemName, SettingsSectionName } from "@shared/settings/settingsNames";

export const MEETING_RECORDING_SECTION_NAME = {
  scope: "app",
  id: "meetingRecording",
  label: "会議の録音",
  words: ["かいぎのろくおん", "kaiginorokuon", "ろくおん", "rokuon", "meeting", "recording", "transcription", "もじおこし"],
} as const satisfies SettingsSectionName;

/** 「会議の録音」の節が自分で描く項目（画面の上から順。準備の 2 つは、選んでいる方法の 1 つだけが出る） */
export const MEETING_RECORDING_METHOD_ITEM_NAME = {
  scope: "app",
  section: "meetingRecording",
  id: "meetingRecording.method",
  label: "会議の録音の文字起こしの方法",
  words: ["かいぎのろくおんのもじおこしのほうほう", "もじおこしのほうほう", "mojiokoshi", "meeting transcription", "whisper", "speech recognition", "method"],
} as const satisfies SettingsItemName;
export const MEETING_RECORDING_LANGUAGE_ITEM_NAME = {
  scope: "app",
  section: "meetingRecording",
  id: "meetingRecording.language",
  label: "会議で話す言語",
  words: ["かいぎではなすげんご", "げんご", "gengo", "meeting language", "language", "にほんご", "english"],
} as const satisfies SettingsItemName;
export const MEETING_RECORDING_LOCAL_SETUP_ITEM_NAME = {
  scope: "app",
  section: "meetingRecording",
  id: "meetingRecording.localSetup",
  label: "会議の録音の Whisper の準備",
  words: ["かいぎのろくおんのうぃすぱーのじゅんび", "じゅんび", "junbi", "whisper", "model", "もでる", "ffmpeg"],
} as const satisfies SettingsItemName;
export const MEETING_RECORDING_MACOS_SETUP_ITEM_NAME = {
  scope: "app",
  section: "meetingRecording",
  id: "meetingRecording.macosSetup",
  label: "会議の録音の macOS の音声認識の準備",
  words: ["かいぎのろくおんのまっくおーえすのおんせいにんしきのじゅんび", "おんせいにんしき", "onseininshiki", "macos", "speech recognition", "じゅんび"],
} as const satisfies SettingsItemName;
export const MEETING_RECORDING_HOTKEY_ITEM_NAME = {
  scope: "app",
  section: "meetingRecording",
  id: "meetingRecording.hotkey",
  label: "会議の録音を始める・止めるキー",
  words: ["かいぎのろくおんをはじめるとめるきー", "ほかのあぷりのうえでもきくきー", "きー", "kii", "hotkey", "shortcut", "global shortcut", "start", "stop"],
} as const satisfies SettingsItemName;
export const MEETING_RECORDING_LICENSES_ITEM_NAME = {
  scope: "app",
  section: "meetingRecording",
  id: "meetingRecording.licenses",
  label: "話者分離のライセンス",
  words: ["わしゃぶんりのらいせんす", "らいせんす", "raisensu", "license", "nvidia", "sortformer", "pyannote", "fluidaudio", "speaker diarization"],
} as const satisfies SettingsItemName;
/** 「会議の録音」の節が自分で描く項目の並び（画面の上から順。drawnSettingsItems でこの順に登録する） */
export const MEETING_RECORDING_DRAWN_ITEMS: readonly SettingsItemName[] = [
  MEETING_RECORDING_METHOD_ITEM_NAME,
  MEETING_RECORDING_LANGUAGE_ITEM_NAME,
  MEETING_RECORDING_LOCAL_SETUP_ITEM_NAME,
  MEETING_RECORDING_MACOS_SETUP_ITEM_NAME,
  MEETING_RECORDING_HOTKEY_ITEM_NAME,
  MEETING_RECORDING_LICENSES_ITEM_NAME,
];

/** meetingRecording の設定の名前の束（画面の並び） */
export const MEETING_RECORDING_SETTINGS_NAMES: FeatureSettingsNames = {
  sections: [MEETING_RECORDING_SECTION_NAME],
  items: [...MEETING_RECORDING_DRAWN_ITEMS],
};
