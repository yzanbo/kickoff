// 拡張点への登録（app/renderer/registry.ts が読む）: 入力欄の音声入力と音声モード・そのキー・アプリの設定の節と、節が自分で描く項目
import { settingsItems, settingsSections } from "@/features/settings/ui";
import { composerSlots } from "@/features/composer/ui";
import { keyItems } from "@/foundation/ui/commands";
import { voiceKeys } from "./keys";
import { voiceItems, voiceSection } from "./settings/appSettings";

export const contributes = [
  composerSlots.item({ kind: "voice", id: "voice", load: () => import("./ComposerVoice").then((m) => m.composerVoice) }),
  settingsSections.item(voiceSection),
  ...voiceItems.map((i) => settingsItems.item(i)),
  ...keyItems(voiceKeys),
];
