import { useEffect, useId, useState, type Dispatch, type KeyboardEvent, type RefObject, type SetStateAction } from "react";
import { matchKeyOf } from "@/foundation/ui/commands";
import { useWindowEvent } from "@/foundation/ui/hooks/useWindowEvent";
import type { KeyInput } from "@/foundation/ui/lib/keys";
import { pickerKeys } from "@/foundation/ui/kit/keys";
import { rovingStep, stepIndex, type RovingKeys } from "./roving";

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

/** 入力欄にピントを置いたまま、候補の位置（index）を動かす（候補・パレット） */
export interface ActiveDescendantOptions<K> {
  mode: "activeDescendant";
  keys: readonly K[];
  /** Enter で決める（位置に候補がなければ undefined） */
  onPick(key: K | undefined): void;
  /**
   * 位置を戻す条件の鍵（打った言葉・絞り込みなど。=== で比べ、変わったら resetTo の端へ戻す）。
   * 描くたびに作り直す物を渡さない（描き直しが止まらない。いくつもの条件は 1 つの文字につなぐ）
   */
  resetKey?: unknown;
  /** 戻す端（省けば先頭。新しいものを下に並べる一覧は末尾） */
  resetTo?: "first" | "last";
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
  const resetKey = o?.resetKey;
  const [resetFor, setResetFor] = useState(() => resetKey);
  if (resetKey !== resetFor) {
    // 関数の鍵を、値を作る関数とみなさせない
    setResetFor(() => resetKey);
    setIndex(o?.resetTo === "last" ? count - 1 : 0);
  }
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
  // 殻が先に使ったキー（2 つ続けるキーの 2 つ目を待っている間のキー）では動かない
  useWindowEvent("keydown", (e) => !e.defaultPrevented && move(e), Boolean(o?.global), true);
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
