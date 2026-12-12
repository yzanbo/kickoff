// remoteImages の設定の節の名前と探す言葉（設定の登録・⌘K・AI の探すツールが読む）
import type { SettingsSectionName } from "@shared/settings/settingsNames";

export const LINKS_SECTION_NAME = { scope: "app", id: "links", label: "リンクと画像", words: ["りんくとがぞう", "がぞう", "rinku", "gazou", "link", "links", "image", "images"] } as const satisfies SettingsSectionName;
