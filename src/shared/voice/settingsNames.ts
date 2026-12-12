// voice の設定の節の名前と探す言葉（設定の登録・⌘K・AI の探すツールが読む）
import type { SettingsSectionName } from "@shared/settings/settingsNames";

export const VOICE_SECTION_NAME = { scope: "app", id: "voice", label: "音声入力", words: ["おんせいにゅうりょく", "onseinyuuryoku", "voice", "dictation", "speech", "mic", "マイク"] } as const satisfies SettingsSectionName;
