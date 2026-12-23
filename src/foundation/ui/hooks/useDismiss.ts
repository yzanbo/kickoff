import { useEffect, useEffectEvent, type RefObject } from "react";
import { onEmbeddedPageFocus } from "@/foundation/ui/lib/embeddedPage";
import { insideLaterLayer, isTopLayer, openLayer, type Layer } from "@/foundation/ui/lib/overlays";

interface DismissOptions {
  /** false の間は何もしない（開いているときだけ有効にする） */
  enabled?: boolean;
  /** 外側の mousedown で閉じるか（既定は閉じる） */
  outside?: boolean;
  /** このセレクタに当たる要素の mousedown では閉じない（開閉ボタン自体など。そちらで開閉する） */
  ignore?: string;
  /**
   * 閉じるキーか（キーの登録の一覧の宣言を読む部品が matchKeyOf を渡す。commands が hooks を読むので、hooks からは一覧を読めない。
   * matchKeyOf は日本語入力の変換をやめる Esc に合わないので、検索欄で変換をやめただけでは閉じない）
   */
  isCloseKey: (e: KeyboardEvent) => boolean;
}

/** 外側のクリックで閉じるものが開いている数（開いている間は、ウィンドウのドラッグ領域を止める） */
let openCount = 0;

/**
 * 外側のクリックで閉じるものが開いている間、<html> に data-dismissable を付ける（layout.css でドラッグ領域を止める）。
 * Electron のドラッグ領域（見出しの行など）を押しても、ページにはクリックが届かず（ウィンドウのドラッグになる）閉じなかったため
 */
function holdDragRegions(): () => void {
  openCount += 1;
  document.documentElement.dataset.dismissable = "";
  return () => {
    openCount -= 1;
    if (openCount === 0) delete document.documentElement.dataset.dismissable;
  };
}

/**
 * ポップオーバー・メニューなどを、外側のクリックと閉じるキー（isCloseKey）で閉じる。
 * 閉じるキーは、いちばん上に開いているもの 1 つだけが受け（isTopLayer）、ほかの Esc（後ろのポップオーバー・右の欄・選んだものを外すキーなど）には伝えない（1 回で 2 つ閉じないように）。
 * ref の要素（いくつか渡せば、そのどれか。ポップオーバーと開いたボタンなど）の中のクリックでは閉じない
 * （ウィンドウのドラッグ領域のクリックでも閉じるよう、開いている間はドラッグ領域を止める）。
 * 後から開いた層（ポップオーバーの中から開いたメニュー。body に出すので要素の上では外にある）の中のクリックも、外側とみなさない
 * （外側とみなすと、⚙ のポップオーバーの中のメニューの項目を押した時点でポップオーバーが閉じてメニューごと消え、選んだものが届かない）。
 * 埋め込みのページ（webview・iframe）の中を押したときも、外側のクリックとして閉じる（mousedown が届かないので、ピントがそこへ移ったことで見る）
 */
export function useDismiss(ref: RefObject<HTMLElement | null> | readonly RefObject<HTMLElement | null>[], onDismiss: () => void, options: DismissOptions) {
  const { enabled = true, outside = true, ignore, isCloseKey } = options;
  const dismiss = useEffectEvent(onDismiss);
  const closeKey = useEffectEvent(isCloseKey);
  // いま渡されている要素（ほかの層の知らせの中からも読む。描く中では呼ばない）
  const currentElements = useEffectEvent(() => (Array.isArray(ref) ? ref : [ref as RefObject<HTMLElement | null>]).map((r) => r.current));

  useEffect(() => {
    if (!enabled) return;
    const elements: Layer = () => currentElements();
    const closeLayer = openLayer(elements);
    const onDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      if (elements().some((el) => el?.contains(target))) return;
      if (ignore && target.closest?.(ignore)) return;
      if (insideLaterLayer(elements, target)) return;
      dismiss();
    };
    /** 外側の要素へ移ったか（中・後から開いた層の中なら閉じない） */
    const outsideOf = (target: Node) => !elements().some((el) => el?.contains(target)) && !insideLaterLayer(elements, target);
    const onKey = (e: KeyboardEvent) => {
      if (!closeKey(e) || !isTopLayer(elements)) return;
      e.stopImmediatePropagation();
      // 開いている <dialog> の Esc（cancel）は伝えるのを止めても起きるので、既定の動きも止める
      // （大きく見た画像の右クリックのメニューを Esc で閉じると、画像のダイアログまで閉じてしまう）
      e.preventDefault();
      dismiss();
    };
    if (outside) window.addEventListener("mousedown", onDown);
    // 埋め込みのページの中を押した（mousedown は届かない）
    const offEmbedded = outside ? onEmbeddedPageFocus((el) => outsideOf(el) && dismiss()) : undefined;
    const release = outside ? holdDragRegions() : undefined;
    // 後ろのものより先に受け取るため、捕捉フェーズで聞く
    window.addEventListener("keydown", onKey, true);
    return () => {
      closeLayer();
      window.removeEventListener("mousedown", onDown);
      offEmbedded?.();
      window.removeEventListener("keydown", onKey, true);
      release?.();
    };
  }, [enabled, outside, ignore]);
}
