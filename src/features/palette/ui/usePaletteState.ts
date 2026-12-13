// ⌘K の状態と操作（描くのは ./CommandPalette.tsx）: 打った言葉・ピル・探す対象ごとの行・画面の中のものの節・中の文の結果・並べた行・
// 選んだときの動き（Enter・⌘Enter・右クリック・「キーを付ける」）
import { useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from "react";
import { createFoldCache } from "@shared/foundation/search/nameMatch";
import { matchKeyOf } from "@/foundation/ui/commands";
import { useDebouncedSearch } from "@/foundation/ui/hooks/useDebouncedSearch";
import { useSetting } from "@/foundation/ui/hooks/useSetting";
import { usePaletteDialog } from "@/foundation/ui/kit/floating/PaletteDialog";
import { useRovingList } from "@/foundation/ui/kit/list/useRovingList";
import { useContextMenu } from "@/foundation/ui/kit/useContextMenu";
import { navigate } from "@/foundation/ui/navigation/router";
import { openShortcutRow } from "@/features/settings/ui";
import { arrangePaletteItems, type PaletteGroup } from "./arrangeModel";
import { idleRows } from "./idleModel";
import { paletteKeys } from "./keys";
import type { PaletteItem } from "./paletteItem";
import { onPills, pillsToStore } from "./pillModel";
import { recentItems } from "./recentItems";
import { recentKey, usageBoosts } from "./recentModel";
import { forgetOpened, recordOpened, recordPicked, useShownKeys } from "./recents";
import { rowActions, type RowAction } from "./rowModel";
import { FEW_SIZE, sectionLimit, viewQueryOf, type SectionSize } from "./sectionModel";
import { nextSelection, orderOf, type SelectionState } from "./selectionModel";
import { familyOf, paletteSources, type PaletteNamedSource, type PaletteSection, type PaletteSource, type PaletteTextSource, type PaletteViewSource } from "./sources";
import { storage } from "./storage";
import { viewSectionRows } from "./viewSections";

export const isNamed = (s: PaletteSource): s is PaletteNamedSource => "useItems" in s;
export const isView = (s: PaletteSource): s is PaletteViewSource => "useSection" in s;
const isText = (s: PaletteSource): s is PaletteTextSource => "search" in s;
const NO_SECTION: PaletteSection = { items: [] };

/** 対象ごとに届いた値と、それを作ったときの打った言葉（打った言葉を変えた 1 回目の描画では、まだ前の言葉の値を持っている。描く前に届き直す） */
interface Reported<T> {
  value: T;
  query: string;
}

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
  // 名前で探す対象の行（対象ごとの hook が NamedRows の中で読み、読んだときの打った言葉と一緒にここへ渡す）
  const [namedBy, setNamedBy] = useState<Record<string, Reported<readonly PaletteItem[]>>>({});
  const report = (id: string, items: readonly PaletteItem[], forQuery: string) =>
    setNamedBy((prev) => (prev[id]?.value === items && prev[id]?.query === forQuery ? prev : { ...prev, [id]: { value: items, query: forQuery } }));
  // 画面の中のものの節（対象ごとの hook が ViewRows の中で読み、ここへ渡す。探す言葉が短ければ空）と、節ごとの広さ（開き直すと 3 件に戻る）
  const [sectionBy, setSectionBy] = useState<Record<string, Reported<PaletteSection>>>({});
  const reportSection = (id: string, section: PaletteSection, forQuery: string) =>
    setSectionBy((prev) => (prev[id]?.value === section && prev[id]?.query === forQuery ? prev : { ...prev, [id]: { value: section, query: forQuery } }));
  const [sizes, setSizes] = useState<Record<string, SectionSize>>({});
  const sizeOf = (id: string): SectionSize => sizes[id] ?? FEW_SIZE;
  const viewQuery = viewQueryOf(query);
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
  // 照合の作り置き（⌘K を開いている間だけ持つ。閉じたら捨てる）
  const [cache] = useState(createFoldCache);

  // 名前で探す対象ごとの行と、画面の中のものの節（対象の順。OFF のピルの対象は、何も打たないときも出さない）
  const named = sources.filter(isNamed).filter((s) => targets.includes(s.id));
  const groups: PaletteGroup[] = named.map((s) => ({ id: s.id, items: namedBy[s.id]?.value ?? [] }));
  const views = sources.filter(isView).filter((s) => targets.includes(s.id));
  const sections = views.map((s) => ({ id: s.id, label: s.label, section: sectionBy[s.id]?.value ?? NO_SECTION }));
  // 探す対象の行と節が、いまの打った言葉で届き直したか（選ぶ行の決め方 ./selectionModel.ts が見る）
  const caughtUp = named.every((s) => namedBy[s.id]?.query === query) && views.every((s) => sectionBy[s.id]?.query === viewQuery);
  const sectionsLoading = sections.some((s) => s.section.loading === true);
  // 使い方の点数（打った言葉ごとに 1 回求めて、行は鍵で引く）
  const boosts = usageBoosts(recents, picks, query, now);
  const boost = (item: PaletteItem) => (item.recent ? (boosts.get(recentKey(item.recent)) ?? 0) : 0);
  // 打ったときは名前の行（合い方の順。最近開いたものにだけ出す行は除く）→ 画面の中のものの節 → 中の文の行。
  // 何も打たないときは最近開いたもの、その下に見出しを持つ対象の行（heads は見出しの位置）
  const idle = typed
    ? null
    : idleRows(
        recentItems(recents, [...groups.flatMap((g) => g.items), ...sections.flatMap((s) => s.section.items)], { shown, more, onMore: () => setMore(true) }),
        named.flatMap((s) => (s.idleHeading === undefined ? [] : [{ id: s.id, heading: s.idleHeading, rows: namedBy[s.id]?.value ?? [] }])),
      );
  const typedRows = idle ? null : arrangeTyped();
  function arrangeTyped(): { items: PaletteItem[]; heads: ReadonlyMap<number, ReactNode> } {
    const names = arrangePaletteItems(
      groups.map((g) => ({ ...g, items: g.items.filter((item) => !item.recentOnly) })),
      query,
      boost,
      cache,
    );
    const view = viewSectionRows(sections, viewQuery, {
      start: names.length,
      boost,
      sizeOf,
      onSize: (id, size) => setSizes((prev) => ({ ...prev, [id]: size })),
      cache,
    });
    return { items: [...names, ...view.items, ...texts.results], heads: new Map(view.heads) };
  }
  const items = idle?.items ?? typedRows?.items ?? [];
  const heads: ReadonlyMap<number, ReactNode> = idle?.heads ?? typedRows?.heads ?? new Map();

  /** 行を選んだとき（inWindow は ⌘Enter・右クリックの「別ウィンドウで開く」。別ウィンドウで開けない行では Enter と同じ） */
  function go(item: PaletteItem | undefined, { inWindow = false }: { inWindow?: boolean } = {}) {
    if (!item) return;
    // 開く前に覚える（開いた画面が描いた知らせと重なっても 1 回に数える）
    if (item.recent) {
      recordPicked(query, item.recent);
      recordOpened(item.recent);
    }
    if (!item.stay) modal.close();
    if (inWindow && item.openInWindow) item.openInWindow();
    else if (item.run) item.run();
    else if (item.route) navigate(item.route);
  }
  const nav = useRovingList({ mode: "activeDescendant", keys: items, onPick: (item) => go(item) });
  // 選んでいる行を鍵で覚える（決め方は ./selectionModel.ts）。描く前（useLayoutEffect）に直すので、ずれた選び方を一度描いてしまうことはない
  const order = orderOf(items.map((item) => item.key));
  const selected = items.at(nav.index)?.key;
  const setIndex = nav.setIndex;
  const held = useRef<SelectionState>({ query, targetKey, order, selected, caughtUp });
  useLayoutEffect(() => {
    const next = nextSelection(held.current, { query, targetKey, order, selected, caughtUp });
    held.current = next.held;
    if (next.index !== null) setIndex(next.index);
  }, [query, targetKey, order, selected, caughtUp, setIndex]);
  // 入力欄の ⌘Enter: 選んでいる行を別ウィンドウで（↑↓・Enter は nav が受ける）
  const onInputKey = (e: KeyboardEvent<HTMLInputElement>): boolean => {
    if (!matchKeyOf(e, paletteKeys.openInWindow)) return false;
    e.preventDefault();
    go(items[nav.index], { inWindow: true });
    return true;
  };
  /** 「キーを付ける」: ⌘K を閉じて、設定の「ショートカット」のその行を開く */
  function bindKey(item: PaletteItem) {
    if (item.keyCommand === undefined) return;
    modal.close();
    openShortcutRow(item.keyCommand);
  }
  // 行の右クリックのメニュー（開いた行を選んでいる行にする。出す項目のない行（「もっと見る」）は開かない）
  const menu = useContextMenu<PaletteItem>();
  const actionsOf = (item: PaletteItem) => rowActions(item, { inRecents: !typed });
  const openMenu = (e: MouseEvent, item: PaletteItem, index: number) => {
    e.preventDefault();
    if (actionsOf(item).length === 0) return;
    nav.setIndex(index);
    menu.open(e, item);
  };
  function act(action: RowAction, item: PaletteItem) {
    if (action === "open") go(item);
    else if (action === "openInWindow") go(item, { inWindow: true });
    else if (action === "bindKey") bindKey(item);
    else if (item.recent) forgetOpened(item.recent);
  }
  const opened = menu.menu;
  const rowMenu = opened && { at: opened.at, item: opened.value, actions: actionsOf(opened.value), onAct: (action: RowAction) => act(action, opened.value), onClose: menu.close };

  const placeholder = `${sources
    .filter((s) => targets.includes(s.id))
    .map((s) => s.label)
    .join("・")}を検索`;
  /** 画面の中のものの節に出したい数（続きを持ち主が読む節は、ここまで読み足す） */
  const wantedOf = (id: string): number => sectionLimit(sizeOf(id));
  return { sources, query, setQuery, viewQuery, typed, modal, pillSources, targets, togglePills, report, reportSection, wantedOf, texts, sectionsLoading, items, heads, go, nav, onInputKey, bindKey, openMenu, rowMenu, placeholder };
}
