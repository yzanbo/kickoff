// ⌘K の何も打たないときの「最近開いたもの」の行。行の名前・印・開き方は、探す対象の持ち主が作った行から引く
// （持ち主の行がないもの = もう開けないもの（消したチャット・ノートなど）・OFF のピルの種類・操作は出ない）
import { ChevronDown } from "lucide-react";
import { Tag } from "@/foundation/ui/kit/Tag";
import type { PaletteItem } from "./paletteItem";
import { recentKey, recentToShow, type RecentEntry } from "./recentModel";

/** ふだん出す数と、「もっと見る」で広げる数（開き直すとふだんの数に戻る） */
const RECENT_SHOWN = 5;
const RECENT_MORE = 20;

/** 最近開いたものの行（新しい順。shown はいま見ているものの鍵。more なら 20 件まで、でなければ 5 件と「もっと見る」） */
export function recentItems(entries: readonly RecentEntry[], named: readonly PaletteItem[], { shown, more, onMore }: { shown: readonly string[]; more: boolean; onMore: () => void }): PaletteItem[] {
  const byKey = new Map<string, PaletteItem>();
  for (const item of named) if (item.recent) byKey.set(recentKey(item.recent), item);
  const rows = recentToShow(entries, { shown: new Set(shown), canShow: (e) => byKey.has(recentKey(e)), limit: RECENT_MORE });
  const items = rows.slice(0, more ? RECENT_MORE : RECENT_SHOWN).flatMap((e) => {
    const item = byKey.get(recentKey(e));
    if (!item) return [];
    // AI のツールが開いたものは、行の右に添える（人が開き直せば外れる）
    return [e.byAi ? { ...item, hintMark: [<Tag key="ai" className="palette-ai-opened">AI が開いた</Tag>, item.hintMark] } : item];
  });
  if (!more && rows.length > RECENT_SHOWN) {
    items.push({ key: "recent-more", label: "もっと見る", text: "もっと見る", hint: `あと ${rows.length - RECENT_SHOWN} 件`, icon: <ChevronDown size={15} />, stay: true, pickLabel: "広げる", run: onMore });
  }
  return items;
}
