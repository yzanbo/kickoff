// conversation が拡張点に出すもの（app/renderer/registry.ts が入れる）: ⌥⌘T チャットの見出しの行の表示・非表示・⌘K のチャット内の文言・チャットの画面と承認と質問の欄のその場所だけで効くキー
import { settingsItems } from "@/features/settings/ui";
import { commands, keyItems } from "@/foundation/ui/commands";
import { readSetting, writeSetting } from "@/foundation/ui/storage";
import { storage } from "./storage";
import { paletteSources } from "@/features/palette/ui";
import { messagePaletteSource } from "./search/paletteSources";
import { conversationDisplayItems } from "./settings/appSettings";
import { appHosts } from "@/foundation/ui/shell/points";
import { conversationHosts } from "./appHosts";
import { conversationKeys } from "./keys";

export const contributes = [
  paletteSources.item(messagePaletteSource),
  commands.item({
    id: "conversation.toggleHeaderRow",
    title: "チャットの見出しの行の表示・非表示",
    // ⌥ を押すと文字が変わるので、キーの位置で見る（Finder・Safari の「ツールバーを隠す」と同じキー）。エディタが先に受けても効く
    keys: "alt+mod+code:KeyT",
    evenIfHandled: true,
    // 全部のウィンドウのチャットにかかる切り替えなので、別ウィンドウでも効く
    windows: "both",
    run: () => writeSetting(storage.settings.headerRowHidden, !readSetting(storage.settings.headerRowHidden)),
  }),
  // 設定の「表示」の欄
  ...conversationDisplayItems.map((i) => settingsItems.item(i)),
  // アプリの根に置く物
  ...conversationHosts.map((h) => appHosts.item(h)),
  ...keyItems(conversationKeys),
];
