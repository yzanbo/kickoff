// ノートの一覧に隠しファイル（「.」で始まる名前）を出すかの切り替え（全プロジェクト・共通のノート・AI に見せないノートで 1 つの設定）。
// 欄の「…」の「隠しファイルを表示」と ⌘⇧.（Finder と同じキー。「…」の項目に添えるキーの表示も、この宣言から出す）
import { Eye } from "lucide-react";
import { commands } from "@/foundation/ui/commands";
import { readSetting, writeSetting } from "@/foundation/ui/storage";
import { storage } from "@/features/notes/ui/storage";

/** 隠しファイルを出す・出さないを切り替える */
export function toggleHiddenFiles() {
  writeSetting(storage.settings.showHiddenFiles, !readSetting(storage.settings.showHiddenFiles));
}

/** ノートの一覧（欄）が画面に見えているか（見えていない所で押して、気づかないまま切り替わらないように。裏のタブの欄は見えない） */
const noteListOnScreen = () => [...document.querySelectorAll(".note-section")].some((el) => el.checkVisibility());

/** ⌘⇧.: ノートの一覧が見えているとき、隠しファイルを出す・出さないを切り替える（Finder と同じ） */
export const hiddenFilesCommand = commands.item({
  id: "notes.toggleHiddenFiles",
  title: "ノートの隠しファイルを表示 / 隠す",
  group: "操作",
  icon: Eye,
  keywords: "のーとのかくしふぁいるをひょうじかくす nootonokakushifairuwohyoujikakusu かくしふぁいる kakushifairu かくす kakusu ひょうじ hyouji どっと dotto dotfiles hidden files show",
  // Shift を押すと「.」が「>」になるので、キーの位置で見る
  keys: "mod+shift+code:Period",
  // ノートの一覧のある別ウィンドウ（ツールパネル・ノートの画面）でも効く
  windows: "both",
  when: noteListOnScreen,
  run: toggleHiddenFiles,
});
