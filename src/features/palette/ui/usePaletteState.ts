// ⌘K の状態と操作（描くのは ./CommandPalette.tsx）: 打った言葉・ピル・探す対象ごとに届いた行と節・中の文の結果・並べた一覧（./listModel.ts）・
// 選んだときの動き（Enter・⌘Enter・右クリック・「キーを付ける」）
import { useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent } from "react";
import { createFoldCache } from "@shared/foundation/search/nameMatch";
import { matchKeyOf } from "@/foundation/ui/commands";
import { useDebouncedSearch } from "@/foundation/ui/hooks/useDebouncedSearch";
import { useSetting } from "@/foundation/ui/hooks/useSetting";
import { usePaletteDialog } from "@/foundation/ui/kit/floating/PaletteDialog";
import { useRovingList } from "@/foundation/ui/kit/list/useRovingList";
import { useContextMenu } from "@/foundation/ui/kit/useContextMenu";
import { navigate } from "@/foundation/ui/navigation/router";
import { openShortcutRow } from "@/features/settings/ui";
import { paletteKeys } from "./keys";
import { paletteList, type PaletteList, type PaletteListInput, type Reported } from "./listModel";
import type { PaletteItem } from "./paletteItem";
import type { RowHandler } from "./PaletteRow";
import { onPills, pillsToStore } from "./pillModel";
import { forgetOpened, recordOpened, recordPicked, useShownKeys } from "./recents";
import { keepsPage, rowActions, type RowAction } from "./rowModel";
import { FEW_SIZE, sectionLimit, viewQueryOf, type SectionSize } from "./sectionModel";
import { nextSelection, orderOf, type SelectionState } from "./selectionModel";
import { paletteSources, withFamily, type FamilySource, type SourceRows } from "./sources";
import { storage } from "./storage";

/**
 * 探す対象のピル（複数選べる。開き直しても覚えておく。1 つは必ず残す。あとから増えたピルは持ち主の初めの値で足す）。
 * hook に分けるのは、ON の対象の配列を覚えた値が変わったときだけ作り直すため（usePaletteState の中で求めると、描くたびに別の配列になり、
 * ↑↓ のたびに対象ごとの部品が描き直す）
 */
function usePills(sources: readonly FamilySource[]) {
  const [stored, setStored] = useSetting(storage.settings.pills);
  const [legacy] = useSetting(storage.settings.targets);
  const targets = onPills(sources, stored, legacy);
  const toggle = (next: readonly string[]) => setStored(pillsToStore(sources, stored, next));
  return { targets, targetKey: targets.join(","), toggle };
}

/**
 * 並べた一覧（入力の組が前と同じなら、前の一覧を返す）と、照合の作り置き（⌘K を開いている間だけ持ち、閉じたら捨てる）。
 * hook に分けるのは、React Compiler が入力で覚えるようにするため（usePaletteState の中で直に求めると、一覧をあとで選んでいる位置と
 * 一緒に読むので、覚える範囲が hook をまたいで外れ、描くたびに求め直す）
 */
function usePaletteList(input: Omit<PaletteListInput, "cache">): PaletteList {
  const [cache] = useState(createFoldCache);
  return paletteList({ ...input, cache });
}

export function usePaletteState(onClose: () => void) {
  // 探す対象（登録は起動で 1 回なので、開いたときに 1 回読んで仲間を付ける）
  const [sources] = useState(() => paletteSources.items().map(withFamily));
  const [query, setQuery] = useState("");
  const typed = query.trim() !== "";
  const modal = usePaletteDialog(onClose);
  const { targets, targetKey, toggle: togglePills } = usePills(sources);
  // 対象ごとに届いた名前の行・画面の中のものの節（対象ごとの hook が ./CommandPalette.tsx の SourceReport の中で読み、
  // 読んだときの言葉と一緒にここへ渡す。節は探す言葉が短ければ空）と、節ごとの広さ（開き直すと 3 件に戻る）
  const [reports, setReports] = useState<Readonly<Record<string, Reported>>>({});
  const report = (id: string, value: SourceRows, forQuery: string) =>
    setReports((prev) => (prev[id]?.value === value && prev[id]?.query === forQuery ? prev : { ...prev, [id]: { value, query: forQuery } }));
  const [sizes, setSizes] = useState<Readonly<Record<string, SectionSize>>>({});
  const viewQuery = viewQueryOf(query);
  // 中身の文で探す対象（入力が止まってから、選んだ対象をまとめて探す。選んでいなければ探さない）
  const textSources = sources.flatMap((s) => (s.family === "text" && targets.includes(s.id) ? [s.source] : []));
  const texts = useDebouncedSearch(textSources.length > 0 ? query : "", (q) => Promise.all(textSources.map((s) => s.search(q).catch(() => []))).then((r) => r.flat()), 200, targetKey);
  // 使い方の点数と最近開いたもの（点数の時刻は開いたときの 1 回だけ読む。描くたびに時刻を読まない）
  const [now] = useState(() => Date.now());
  const [recents] = useSetting(storage.settings.opened);
  const [picks] = useSetting(storage.settings.picks);
  const shown = useShownKeys();
  // 「もっと見る」で広げたか（開き直すと 5 件に戻る）
  const [more, setMore] = useState(false);

  // 並べた一覧（選んでいる行は入れない。↑↓・ポインタで選び直しても求め直さない）
  const { items, heads, caughtUp, sectionsLoading } = usePaletteList({
    sources,
    targets,
    query,
    viewQuery,
    reports,
    texts: texts.results,
    recents,
    picks,
    now,
    shown,
    more,
    onMore: () => setMore(true),
    sizes,
    onSize: (id, size) => setSizes((prev) => ({ ...prev, [id]: size })),
  });

  /** 行を選んだとき（inWindow は ⌘Enter・右クリックの「別ウィンドウで開く」。別ウィンドウで開けない行では Enter と同じ） */
  function go(item: PaletteItem | undefined, { inWindow = false }: { inWindow?: boolean } = {}) {
    if (!item) return;
    // 開く前に覚える（開いた画面が描いた知らせと重なっても 1 回に数える）
    if (item.recent) {
      recordPicked(query, item.recent);
      recordOpened(item.recent);
    }
    if (!item.stay) {
      if (keepsPage(item, { inWindow })) modal.close();
      else modal.revealPage();
    }
    if (inWindow && item.openInWindow) item.openInWindow();
    else if (item.run) item.run();
    else if (item.route) navigate(item.route);
  }
  const nav = useRovingList({ mode: "activeDescendant", keys: items, onPick: (item) => go(item) });
  const { setIndex } = nav;
  // 選んでいる行を鍵で覚える（決め方は ./selectionModel.ts）。描く前（useLayoutEffect）に直すので、ずれた選び方を一度描いてしまうことはない
  const order = orderOf(items.map((item) => item.key));
  const selected = items.at(nav.index)?.key;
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
  const { menu: opened, open: openContextMenu, close: closeMenu } = useContextMenu<PaletteItem>();
  const actionsOf = (item: PaletteItem) => rowActions(item, { inRecents: !typed });
  const openMenu = (e: MouseEvent, item: PaletteItem, index: number) => {
    e.preventDefault();
    if (actionsOf(item).length === 0) return;
    setIndex(index);
    openContextMenu(e, item);
  };
  function act(action: RowAction, item: PaletteItem) {
    if (action === "open") go(item);
    else if (action === "openInWindow") go(item, { inWindow: true });
    else if (action === "bindKey") bindKey(item);
    else if (item.recent) forgetOpened(item.recent);
  }
  const rowMenu = opened && { at: opened.at, item: opened.value, actions: actionsOf(opened.value), onAct: (action: RowAction) => act(action, opened.value), onClose: closeMenu };
  // 行の受け手（どの行も同じものを受けるので、↑↓ で一覧を描き直しても、行の中は前に描いたものを使える）
  const onRow: RowHandler = (input, item, index, e) => {
    if (input === "pick") go(item);
    else if (input === "bindKey") bindKey(item);
    else openMenu(e, item, index);
  };

  const placeholder = `${sources
    .filter((s) => targets.includes(s.id))
    .map((s) => s.label)
    .join("・")}を検索`;
  /** 画面の中のものの節に出したい数（続きを持ち主が読む節は、ここまで読み足す） */
  const wantedOf = (id: string): number => sectionLimit(sizes[id] ?? FEW_SIZE);
  return { sources, query, setQuery, viewQuery, typed, modal, targets, togglePills, report, wantedOf, textsLoading: texts.loading, sectionsLoading, items, heads, nav, onInputKey, onRow, rowMenu, placeholder };
}
