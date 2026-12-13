import { useEffect, useId, useState, type Dispatch, type KeyboardEvent, type RefObject, type SetStateAction } from "react";
import { matchKeyOf, type KeyEntry } from "@/foundation/ui/commands";
import { useWindowEvent } from "@/foundation/ui/hooks/useWindowEvent";
import type { KeyInput } from "@/foundation/ui/lib/keys";
import { pickerKeys } from "@/foundation/ui/kit/keys";

/**
 * 次・前のキーで位置を 1 つ動かす。候補・メニュー・選ぶ欄で同じ決まり: 端では回り込む（最後の次は先頭、先頭から戻ると最後。
 * macOS のメニューと同じ）。まだ選んでいなければ（index が範囲の外）、次で先頭・前で最後。候補がなければ -1。
 * wrap: false は端で止まる（選ぶものに足すキー。回り込むと離れた 2 か所が選ばれるため。Finder と同じ）
 */
export function stepIndex(index: number, step: 1 | -1, count: number, wrap = true): number {
  if (count <= 0) return -1;
  if (index < 0 || index >= count) return step > 0 ? 0 : count - 1;
  return wrap ? (index + step + count) % count : Math.min(Math.max(index + step, 0), count - 1);
}

/**
 * 並び order の中で current の次・前のもの（stepIndex と同じ決まり。current が並びになければ次で先頭・前で最後）。
 * 動く先がない（並びが空・current しかない）なら null（同じものを開き直さない。パネルの次・前のタブ・次・前のチャットを開く）
 */
export function stepItem<T>(order: readonly T[], current: T | null, step: 1 | -1): T | null {
  const at = current === null ? -1 : order.indexOf(current);
  if (order.length === 0 || (at >= 0 && order.length === 1)) return null;
  return order[stepIndex(at, step, order.length)];
}

/** 位置を動かすキー（次・前の宣言。メニューは kit/keys の menuKeys、横の組は tabsKeys など） */
export interface RovingKeys {
  next: KeyEntry;
  previous: KeyEntry;
}

/** 押したキーが位置を動かす向き（動かさないキー・日本語入力の変換中のキーは null） */
export function rovingStep(e: KeyInput, keys: RovingKeys): 1 | -1 | null {
  return matchKeyOf(e, keys.next) ? 1 : matchKeyOf(e, keys.previous) ? -1 : null;
}

/**
 * ポインタを乗せた行を選ぶ（候補・パレットの行）。選ぶのはポインタを動かしたときだけ（mousemove）。
 * 止まったポインタの下に行が来たとき（開いた直後・↑↓ で送ってスクロールしたとき）も Chromium は mouseenter を出すため、
 * mouseenter で選ぶと、先頭の行やキーで選んだ行がポインタの下の行に奪われる（⌘K を開いて ↵ で直前のものに戻れない）
 */
export const hoverSelect = (select: () => void): { onMouseMove(): void } => ({ onMouseMove: select });

/** 候補（role="option"）に付ける id・aria-selected と、ポインタを動かしたら選ぶ（hoverSelect） */
export interface OptionProps {
  id: string;
  "aria-selected": boolean;
  onMouseMove(): void;
}

/** 入力欄にピントを置いたまま、候補の位置（index）を動かす（候補・パレット）。候補が変わったら、呼ぶ側で setIndex(0) する */
export interface ActiveDescendantOptions<K> {
  mode: "activeDescendant";
  keys: readonly K[];
  /** Enter で決める（位置に候補がなければ undefined） */
  onPick(key: K | undefined): void;
}

export interface ActiveDescendantList {
  index: number;
  setIndex: Dispatch<SetStateAction<number>>;
  /** 入力欄の keydown（候補の一覧のキー pickerKeys で動かし・決める。日本語入力の変換中のキーは見ない） */
  onKeyDown(e: KeyboardEvent<HTMLElement>): void;
  /** 入力欄の aria-activedescendant（位置に候補がなければ undefined） */
  activeId: string | undefined;
  /** 候補（role="option"）の id と aria-selected と、ポインタを動かしたらその候補を選ぶ（中の押せる部品でなく、候補に付ける） */
  optionProps(index: number): OptionProps;
}

/** 項目にピントを移す（メニュー・Segmented）。項目は入れ物の中の要素から拾う */
export interface FocusOptions {
  mode: "focus";
  /** 入れ物（省けば keydown を受けた要素。global・focusSelf では渡す） */
  ref?: RefObject<HTMLElement | null>;
  /** 項目を移るキー（メニューは menuKeys、横の組は tabsKeys など） */
  moveKeys: RovingKeys;
  /** 動ける項目（既定: 入れ物の中の押せるボタン）。from はいまピントのある要素 */
  items?(root: HTMLElement, from: Element | null): HTMLElement[];
  /** ウィンドウの keydown を先に（捕捉で）受ける。ピントが入れ物の外にあっても動かす（開いたメニュー） */
  global?: boolean;
  /** 付けたとき入れ物そのものにピントを置き、項目は選んでいない状態から始める（開いたメニュー） */
  focusSelf?: boolean;
  /** ピントを移した項目（Segmented は移した項目を選ぶ） */
  onMove?(item: HTMLElement): void;
}

export interface FocusList {
  /** 入れ物の keydown（global なら付けなくてよい） */
  onKeyDown(e: KeyboardEvent<HTMLElement>): void;
}

const pressableButtons = (root: HTMLElement) => [...root.querySelectorAll<HTMLElement>("button:not(:disabled)")];

function useActiveDescendant<K>(o: ActiveDescendantOptions<K> | null): ActiveDescendantList {
  const [index, setIndex] = useState(0);
  const baseId = useId();
  const count = o?.keys.length ?? 0;
  const onKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    // 変換中の ↑↓（候補を選ぶ）・Enter（確定する）は、変換に使う（matchKeyOf が合わせない）
    if (!o) return;
    const step = rovingStep(e, pickerKeys);
    if (step !== null) {
      e.preventDefault();
      setIndex((i) => stepIndex(i, step, count));
    } else if (matchKeyOf(e, pickerKeys.pick)) {
      e.preventDefault();
      o.onPick(o.keys[index]);
    }
  };
  return {
    index,
    setIndex,
    onKeyDown,
    activeId: index >= 0 && index < count ? `${baseId}-${index}` : undefined,
    optionProps: (i) => ({ id: `${baseId}-${i}`, "aria-selected": i === index, ...hoverSelect(() => setIndex(i)) }),
  };
}

function useFocusList(o: FocusOptions | null): FocusList {
  const ref = o?.ref;
  const focusSelf = o?.focusSelf ?? false;
  useEffect(() => {
    const root = ref?.current;
    if (!focusSelf || !root) return;
    // Esc・↑↓ を入れ物で受け取れるよう、入れ物そのものにピントを置く。先頭の項目に置くと、直前にキーを使っていたとき、
    // 右クリックで開いただけでも先頭の項目にピントの枠が出るため
    root.setAttribute("tabindex", "-1");
    root.focus({ preventScroll: true });
  }, [ref, focusSelf]);
  const move = (e: KeyInput & { currentTarget: EventTarget | null; preventDefault(): void }) => {
    const root = o?.ref ? o.ref.current : e.currentTarget instanceof HTMLElement ? e.currentTarget : null;
    const step = o ? rovingStep(e, o.moveKeys) : null;
    if (!o || !root || step === null) return;
    e.preventDefault();
    const active = document.activeElement;
    const list = (o.items ?? pressableButtons)(root, active);
    const next = list[stepIndex(list.indexOf(active as HTMLElement), step, list.length)];
    if (!next) return;
    next.focus();
    o.onMove?.(next);
  };
  useWindowEvent("keydown", move, Boolean(o?.global), true);
  return { onKeyDown: move };
}

/**
 * キーで動く位置。mode で 2 つの形がある: activeDescendant = 入力欄にピントを置いたまま位置を動かす（候補・パレット）/
 * focus = 項目にピントを移す（メニュー・Segmented）
 */
export function useRovingList<K>(o: ActiveDescendantOptions<K>): ActiveDescendantList;
export function useRovingList(o: FocusOptions): FocusList;
export function useRovingList<K>(o: ActiveDescendantOptions<K> | FocusOptions): ActiveDescendantList | FocusList {
  const descendant = useActiveDescendant(o.mode === "activeDescendant" ? o : null);
  const focus = useFocusList(o.mode === "focus" ? o : null);
  return o.mode === "focus" ? focus : descendant;
}
