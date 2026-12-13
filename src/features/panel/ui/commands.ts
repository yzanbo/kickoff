// panel のコマンドのうち ⌘K にも出すもの: ⇧⌘T 閉じたタブを開き直す
import { Undo2 } from "lucide-react";
import { commands } from "@/foundation/ui/commands";
import { reopenClosedTab, reopenTarget } from "./state/closedTabs";

/** ⌘K の行は、⌘K を開く前にピントのあった欄で戻るタブの名前を添える（戻せるタブがなければ出さない） */
export const reopenClosedTabCommand = commands.item({
  id: "panel.reopenClosedTab",
  title: "閉じたタブを開き直す",
  group: "操作",
  icon: Undo2,
  keywords: "とじたたぶをひらきなおす tojitatabuwohirakinaosu とじた tojita たぶ tabu ひらきなおす hirakinaosu もどす modosu reopen closed tab undo",
  keys: "shift+mod+t",
  windows: "both",
  run: () => reopenClosedTab(),
  paletteTarget: reopenTarget,
});
