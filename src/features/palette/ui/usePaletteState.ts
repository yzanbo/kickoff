// ⌘K の状態と操作（描くのは ./CommandPalette.tsx）: 打った言葉・ピル・探す対象ごとの行・中の文の結果・並べた行・選んだときの動き
import { useEffect, useState } from "react";
import { useDebouncedSearch } from "@/foundation/ui/hooks/useDebouncedSearch";
import { useSetting } from "@/foundation/ui/hooks/useSetting";
import { usePaletteDialog } from "@/foundation/ui/kit/floating/PaletteDialog";
import { useRovingList } from "@/foundation/ui/kit/list/useRovingList";
import { navigate } from "@/foundation/ui/navigation/router";
import { arrangePaletteItems, type PaletteGroup } from "./arrangeModel";
import type { PaletteItem } from "./paletteItem";
import { onPills, pillsToStore } from "./pillModel";
import { recentItems } from "./recentItems";
import { recentKey, usageBoost } from "./recentModel";
import { recordOpened, recordPicked, useShownKeys } from "./recents";
import { familyOf, paletteSources, type PaletteNamedSource, type PaletteSource, type PaletteTextSource } from "./sources";
import { storage } from "./storage";

export const isNamed = (s: PaletteSource): s is PaletteNamedSource => "useItems" in s;
const isText = (s: PaletteSource): s is PaletteTextSource => "search" in s;

export function usePaletteState() {
  const sources = paletteSources.items();
  const [query, setQuery] = useState("");
  const typed = query.trim() !== "";
  const modal = usePaletteDialog();
  // 探す対象のピル（複数選べる。開き直しても覚えておく。1 つは必ず残す。あとから増えたピルは持ち主の初めの値で足す）
  const [stored, setStored] = useSetting(storage.settings.pills);
  const [legacy] = useSetting(storage.settings.targets);
  const pillSources = sources.map((s) => ({ id: s.id, label: s.label, family: familyOf(s), byDefault: s.byDefault }));
  const targets = onPills(pillSources, stored, legacy);
  const targetKey = targets.join(",");
  const togglePills = (next: readonly string[]) => setStored(pillsToStore(pillSources, stored, next));
  // 名前で探す対象の行（対象ごとの hook が NamedRows の中で読み、ここへ渡す）
  const [namedBy, setNamedBy] = useState<Record<string, readonly PaletteItem[]>>({});
  const report = (id: string, items: readonly PaletteItem[]) => setNamedBy((prev) => (prev[id] === items ? prev : { ...prev, [id]: items }));
  // 中身の文で探す対象（入力が止まってから、選んだ対象をまとめて探す。選んでいなければ探さない）
  const textSources = sources.filter(isText).filter((s) => targets.includes(s.id));
  const texts = useDebouncedSearch(textSources.length > 0 ? query : "", (q) => Promise.all(textSources.map((s) => s.search(q).catch(() => []))).then((r) => r.flat()), 200, targetKey);
  // 使い方の点数と最近開いたもの（点数の時刻は開いたときの 1 回だけ読む。描くたびに時刻を読まない）
  const [now] = useState(() => Date.now());
  const [recents] = useSetting(storage.settings.recents);
  const [picks] = useSetting(storage.settings.picks);
  const shown = useShownKeys();
  // 「もっと見る」で広げたか（開き直すと 5 件に戻る）
  const [more, setMore] = useState(false);

  // 名前で探す対象ごとの行（対象の順。OFF のピルの対象は、何も打たないときも出さない）
  const groups: PaletteGroup[] = sources
    .filter(isNamed)
    .filter((s) => targets.includes(s.id))
    .map((s) => ({ id: s.id, items: namedBy[s.id] ?? [] }));
  const items = typed
    ? arrangePaletteItems(groups, texts.results, query, (item) => (item.recent ? usageBoost(recents, picks, recentKey(item.recent), query, now) : 0))
    : recentItems(
        recents,
        groups.flatMap((g) => g.items),
        { shown, more, onMore: () => setMore(true) },
      );

  function go(item: PaletteItem | undefined) {
    if (!item) return;
    // 開く前に覚える（開いた画面が描いた知らせと重なっても 1 回に数える）
    if (item.recent) {
      recordPicked(query, item.recent);
      recordOpened(item.recent);
    }
    if (!item.stay) modal.close();
    if (item.run) item.run();
    else if (item.route) navigate(item.route);
  }
  const nav = useRovingList({ mode: "activeDescendant", keys: items, onPick: go });
  useEffect(() => nav.setIndex(0), [query, targetKey]);

  const placeholder = `${sources
    .filter((s) => targets.includes(s.id))
    .map((s) => s.label)
    .join("・")}を検索`;
  return { sources, query, setQuery, typed, modal, pillSources, targets, togglePills, report, texts, items, go, nav, placeholder };
}
