import { useEffect, useRef, type FocusEvent, type RefObject } from "react";
import { focusKeyAfter, focusMoveOf, type FocusSpot } from "./headerTasksModel";

/** ↑↓ でたどる項目（行と、畳める見出し。画面の並び = navKeys の順） */
export const navItems = (root: HTMLElement): HTMLElement[] => [...root.querySelectorAll<HTMLElement>("[data-nav-key]")];

/**
 * ピントの置き場所。置くのは、開いた・初めて一覧が届いた・ピントが失われた（ピントのあった行が消えた・別のまとまりへ移って作り直された・
 * 読めて「もう一度」が消えた）ときだけで、ほかの更新では触らない（⌘K などを上に出している間も、ピントはその中にあるので触らない）。
 * 失われたときの置き直しはスクロールさせない（離れた所を読んでいる利用者の位置を動かさない）
 */
export function useHeaderTasksFocus({
  bodyRef,
  anchor,
  navKeys,
}: {
  /** 中身の入れ物（たどれる項目がないときのピントの置き場） */
  bodyRef: RefObject<HTMLElement | null>;
  /** 開いたボタン */
  anchor: RefObject<HTMLElement | null>;
  navKeys: readonly string[];
}) {
  const opened = useRef(false);
  const arrived = useRef(false);
  /** 直前にピントのあった項目 */
  const lastKey = useRef<string | null>(null);
  /** 直前に描いたときの navKeys（更新のあとの並びには、消えた項目が何番目だったかが残っていない） */
  const prevKeys = useRef<readonly string[]>([]);
  // 描くたびに見る（ピントが失われるのは、行が描き直されたとき）
  useEffect(() => {
    const body = bodyRef.current;
    if (!body) return;
    const focusOn = (key: string | null, options?: FocusOptions) => (navItems(body).find((el) => el.dataset.navKey === key) ?? body).focus(options);
    const first = navKeys[0] ?? null;
    const active = document.activeElement;
    const spot: FocusSpot = active === null || active === document.body ? "lost" : active.contains(body) || active === anchor.current ? "holder" : "elsewhere";
    const move = focusMoveOf({ opened: opened.current, arrived: arrived.current, hasItems: first !== null, spot });
    if (move === "first") focusOn(first);
    else if (move === "restore") focusOn(focusKeyAfter(prevKeys.current, navKeys, lastKey.current), { preventScroll: true });
    opened.current = true;
    if (first !== null) arrived.current = true;
    prevKeys.current = navKeys;
  });
  return {
    /** 入れ物の onFocus: ピントのある項目を覚える */
    rememberFocus: (e: FocusEvent<HTMLElement>) => {
      const key = e.target.closest<HTMLElement>("[data-nav-key]")?.dataset.navKey;
      if (key !== undefined) lastKey.current = key;
    },
  };
}
