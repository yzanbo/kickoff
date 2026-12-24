import { useState } from "react";

/** クリックの修飾キー（MouseEvent の一部） */
interface Modifiers {
  metaKey: boolean;
  ctrlKey: boolean;
  shiftKey: boolean;
}

/**
 * 項目が並び order() の何番目か（-1 は見つからない）。同じ項目が並びの 2 か所に出るとき（サイドバーの要対応と下の一覧）、押した方の位置を指す。
 * 位置は呼ぶたびに読む（起点を選んでから並びが変わっても、その項目の今の位置を返すように）
 */
export type Spot = () => number;

/** key の並びの中の位置（at がその key を指していればそこ。同じ key が 2 か所に並ぶとき押した方を使う。なければ最初の位置） */
const indexIn = <K>(order: readonly K[], key: K, at: number | undefined) => (at !== undefined && order[at] === key ? at : order.indexOf(key));

/**
 * order の中の from から to までの並び（from がない・order に見つからなければ to だけ）。
 * at は from・to の並びの中の位置（同じ項目が 2 か所に並ぶとき、押した行の位置で範囲を決める。指す所がその項目でなければ最初の位置）
 */
export function rangeOf<K>(order: readonly K[], from: K | null, to: K, at: { from?: number; to?: number } = {}): K[] {
  const a = from === null ? -1 : indexIn(order, from, at.from);
  const b = indexIn(order, to, at.to);
  if (a < 0 || b < 0) return [to];
  return order.slice(Math.min(a, b), Math.max(a, b) + 1);
}

/** 選んでいるもの（picked）から、いまない項目を外す（外すものがなければ同じ配列を返す。描くたびに呼んでも state を替えないように） */
export function keepAlive<K>(picked: readonly K[], alive: ReadonlySet<K>): readonly K[] {
  return picked.every((k) => alive.has(k)) ? picked : picked.filter((k) => alive.has(k));
}

/** 選んでいるもの（picked）に keys を足す（並びは選んだ順。重ねない） */
export function addKeys<K>(picked: readonly K[], keys: readonly K[]): K[] {
  return [...new Set([...picked, ...keys])];
}

/** 選んでいるもの（picked）から keys を外す（外すものがなければ同じ配列を返す。keepAlive と同じ） */
export function removeKeys<K>(picked: readonly K[], keys: ReadonlySet<K>): readonly K[] {
  return picked.some((k) => keys.has(k)) ? picked.filter((k) => !keys.has(k)) : picked;
}

/**
 * 一覧の複数選択。決まりは 1 つ:
 * ⌘ / Ctrl ＋クリックで 1 つずつ足す・外す（起点にする）、Shift ＋クリックで起点から押したものまでの範囲を、いま選んでいるものに足す
 * （選んだものは減らさない。起点がなければ押したものから）。ふつうのクリックは選ぶのをやめる（呼ぶ側はふだんの動きをする）。
 * order は範囲を決める並び（サイドバーは画面の並び、送信待ちは列の順）。existing はいまある項目で、消えたものは消えたときに選択から外す
 * （アーカイブ済みを出し直すなどで戻っても、選んだ状態で出さない）。起点が消えたら起点もなくす。
 * selected は existing の並びで返す。選ぶのをやめるキーで外すのは kit/list/itemKeyActions の clearPicksOnKey。
 * 同じ項目が並びに 2 回出るなら、押した所の位置（Spot）を渡す（起点も押した所で覚える）
 */
export function useMultiSelect<K>(existing: readonly K[], order: () => readonly K[]) {
  const [picked, setPicked] = useState<readonly K[]>([]);
  // 起点（at は押した所の位置。なければ並びの最初の位置）
  const [anchor, setAnchor] = useState<{ key: K; at?: Spot } | null>(null);
  const alive = new Set(existing);
  // 消えた項目は、消えた回の描画で state からも外す（描いている間に state を合わせ直す React の決まった書き方。外すものがなければ何もしない）
  const live = keepAlive(picked, alive);
  if (live !== picked) setPicked(live);
  if (anchor !== null && !alive.has(anchor.key)) setAnchor(null);
  const pickedSet = new Set(live);
  const selected = existing.filter((k) => pickedSet.has(k));
  const ids = new Set(selected);
  // 続けて呼んでも取りこぼさないよう、いまの値から足す・外す（この回に消えた項目も外す）
  const update = (change: (now: readonly K[]) => readonly K[]) => setPicked((prev) => change(keepAlive(prev, alive)));

  /** from（起点）から key（at の所）までの範囲 */
  const range = (from: { key: K; at?: Spot } | null, key: K, at?: Spot) => rangeOf(order(), from?.key ?? null, key, { from: from?.at?.(), to: at?.() });
  const toggle = (key: K, at?: Spot) => {
    update((now) => (now.includes(key) ? now.filter((k) => k !== key) : [...now, key]));
    setAnchor({ key, at });
  };
  const extend = (key: K, at?: Spot) => {
    update((now) => addKeys(now, range(anchor, key, at)));
    if (anchor === null) setAnchor({ key, at });
  };
  const add = (key: K, at?: Spot) => {
    update((now) => addKeys(now, [key]));
    if (anchor === null) setAnchor({ key, at });
  };
  const clear = () => {
    if (selected.length > 0) setPicked([]);
    setAnchor(null);
  };
  // 描いたときの alive は使わない（操作が終わってから呼ぶので、その間に増えて選んだ項目まで外さないため）
  const remove = (keys: readonly K[]) => {
    const gone = new Set(keys);
    setPicked((prev) => removeKeys(prev, gone));
    setAnchor((prev) => (prev !== null && gone.has(prev.key) ? null : prev));
  };
  return {
    /** 選んでいるもの（existing の並び） */
    selected,
    ids,
    has: (key: K) => ids.has(key),
    toggle,
    /** 起点からこれまでの範囲を足す */
    extend,
    /** 選んでいるものに足す（キーボードの Shift+↑↓） */
    add,
    /** keys だけを外す（まとめての操作が済んだもの。操作の間に選んだものは残す。起点も外したら、起点をなくす） */
    remove,
    clear,
    /**
     * 行のクリック: ⌘ / Ctrl なら足す・外す、Shift なら範囲を足して true（選ぶ操作をした）。
     * 修飾キーがなければ選ぶのをやめて false（呼ぶ側は開くなどのふだんの動きをする）。
     * current は、まだ何も選んでいないときに、ふだんの選び方で選んでいる行（ノートの一覧の開いているノートなど）。
     * あれば Finder と同じく、それも選んだものに入れて起点にする（⌘ で 2 つ目を押せば 2 つ、Shift ならそこからの範囲）。
     * at は押した所の位置（同じ項目が 2 か所に並ぶときだけ要る）
     */
    click: (e: Modifiers, key: K, current?: K | null, at?: Spot): boolean => {
      if (!e.shiftKey && !e.metaKey && !e.ctrlKey) {
        clear();
        return false;
      }
      const start = selected.length === 0 && current != null && alive.has(current) ? current : null;
      if (e.shiftKey) {
        const from = anchor ?? (start === null ? null : { key: start });
        update((now) => addKeys(now, range(from, key, at)));
        if (anchor === null) setAnchor(from ?? { key, at });
        return true;
      }
      if (start !== null && start !== key) update((now) => addKeys(now, [start]));
      toggle(key, at);
      return true;
    },
  };
}
