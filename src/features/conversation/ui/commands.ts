// conversation のコマンド: ⌥⌘T チャットの見出しの行の表示・非表示（⌘K にも出す）
import { PanelTop } from "lucide-react";
import { commands } from "@/foundation/ui/commands";
import { readSetting, writeSetting } from "@/foundation/ui/storage";
import { storage } from "./storage";

export const headerRowCommand = commands.item({
  id: "conversation.toggleHeaderRow",
  title: "チャットの見出しの行の表示・非表示",
  group: "操作",
  icon: PanelTop,
  keywords: "ちゃっとのみだしのぎょうのひょうじひひょうじ chattonomidashinogyounohyoujihihyouji みだし midashi ぎょう gyou ひょうじ hyouji ひひょうじ hihyouji へっだー heddaa ヘッダー header row show hide",
  // ⌥ を押すと文字が変わるので、キーの位置で見る（Finder・Safari の「ツールバーを隠す」と同じキー）
  keys: "alt+mod+code:KeyT",
  evenIfHandled: true,
  // 全部のウィンドウのチャットにかかる切り替えなので、別ウィンドウでも効く
  windows: "both",
  run: () => writeSetting(storage.settings.headerRowHidden, !readSetting(storage.settings.headerRowHidden)),
});
