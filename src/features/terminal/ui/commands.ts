// terminal のコマンドのうち ⌘K にも出すもの: ⌃` ⌘J ターミナルの開閉・⌃⇧` 新しいターミナル
import { PanelBottom, SquareTerminal } from "lucide-react";
import { commands } from "@/foundation/ui/commands";
import { bottomNewTerminals, bottomToggles } from "./bottom/useBottomPanel";

/** ⌃` はキーの位置で見る。ターミナルの中でも効くよう capture フェーズで受ける */
export const toggleBottomCommand = commands.item({
  id: "terminal.toggleBottom",
  title: "ターミナルの開閉",
  group: "操作",
  icon: PanelBottom,
  keywords: "たーみなるのかいへい taaminarunokaihei たーみなる taminaru taaminaru しぇる shell かいへい kaihei ひらく hiraku とじる tojiru ふったー futta フッター 下のパネル terminal bottom panel toggle",
  keys: ["ctrl+code:Backquote", "mod+j"],
  capture: true,
  run: () => bottomToggles.run(),
});

/** ⌃⇧`（VS Code と同じ）。⇧ で「~」が出るので、⌃` と同じくキーの位置で書く。別ウィンドウで押したら、本体のウィンドウを前に出して、下のパネルに開く */
export const newTerminalCommand = commands.item({
  id: "terminal.new",
  title: "新しいターミナル",
  group: "操作",
  icon: SquareTerminal,
  keywords: "あたらしいたーみなる atarashiitaaminaru あたらしい atarashii たーみなる taminaru taaminaru しぇる shell しんき shinki 新規 new terminal console",
  keys: "ctrl+shift+code:Backquote",
  capture: true,
  fromPopout: "main",
  run: () => bottomNewTerminals.run(),
});
