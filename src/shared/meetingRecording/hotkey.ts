// 会議の録音を始める・止める、ほかのアプリの上でも効くキー（Electron の accelerator の形。メインが登録し、画面のキーの一覧にも出す）

/**
 * 既定のキー。開発版は製品版と取り合わないよう別のキーにする（同じキーは先に登録した方だけが受ける）。
 * ⌃⌥⌘ の 3 つ押しは、ほかのアプリの既定のキーにほとんど使われていないので選んだ（R = 録る、開発版は D = 開発）
 */
export const MEETING_RECORDING_DEFAULT_HOTKEYS = {
  production: "Control+Option+Command+R",
  development: "Control+Option+Command+D",
} as const;

/** 設定の値（null = 既定）から、登録するキー */
export const meetingRecordingHotkeyOf = (value: string | null, dev: boolean): string => value ?? MEETING_RECORDING_DEFAULT_HOTKEYS[dev ? "development" : "production"];
