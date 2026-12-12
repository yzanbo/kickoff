// palette のコマンド（⌘K の操作の行に出すもの）
import { History } from "lucide-react";
import { commands } from "@/foundation/ui/commands";
import { confirm } from "@/foundation/ui/kit/ask";
import { clearRecents } from "./recents";

/** 最近開いたものと使い方の点数を消す（取り消せないので確かめる。⌘K の並びは初めに戻る） */
export const clearRecentsCommand = commands.item({
  id: "palette.clearRecents",
  title: "最近開いたものをすべて消す",
  group: "操作",
  icon: History,
  keywords: "さいきん saikin りれき rireki 履歴 けす kesu 消す clear recent history",
  run: () =>
    void confirm({ title: "最近開いたものをすべて消しますか？", message: "⌘K の「最近開いたもの」と、よく開くものを上に並べる使い方の記録を消します。チャット・ノートは消えません。", confirmLabel: "消す", danger: true }).then((ok) => {
      if (ok) clearRecents();
    }),
});
