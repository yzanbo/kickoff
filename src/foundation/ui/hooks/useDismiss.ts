import { useEffect, useEffectEvent, type RefObject } from "react";

interface DismissOptions {
  /** false の間は何もしない（開いているときだけ有効にする） */
  enabled?: boolean;
  /** 外側の mousedown で閉じるか（既定は閉じる） */
  outside?: boolean;
  /** このセレクタに当たる要素の mousedown では閉じない（開閉ボタン自体など。そちらで開閉する） */
  ignore?: string;
  /**
   * 閉じるキー（isCloseKey）の扱い
   * - "stop": 先に受け取って閉じ、ほかの Esc（パネルを閉じる・下の <dialog> を閉じるなど）には伝えない（重なったいちばん上だけ閉じる）
   * - "pass": 閉じたうえで、ほかの Esc にも伝える
   * - "none": キーでは閉じない
   */
  escape?: "stop" | "pass" | "none";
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

/** 埋め込みのページ（埋め込みブラウザの webview・HTML のノートの iframe）か。中を押してもこのページには mousedown が届かない */
const isEmbeddedPage = (el: Element | null): el is HTMLElement => el instanceof HTMLElement && (el.tagName === "WEBVIEW" || el.tagName === "IFRAME");

/** 開いている層（useDismiss を使うポップオーバー・メニュー）の要素。開いた順 */
type Layer = () => (HTMLElement | null)[];
const layers: Layer[] = [];

/** target が、layer より後に開いた層（その中から開いたメニューなど）の中にあるか */
function insideLaterLayer(layer: Layer, target: Node): boolean {
  const index = layers.indexOf(layer);
  return layers.slice(index + 1).some((later) => later().some((el) => el?.contains(target)));
}

/**
 * target を含む、いま開いている層の要素（ポップオーバー・メニューと、それを開いたボタンなど）。後から開いた層から順に。
 * 開いたボタンにピントを置いたまま、開いた中身を相手にするキー（⌘R で取り直す。kit/refreshKey.ts）が読む
 */
export const layersHolding = (target: Node): HTMLElement[][] =>
  layers
    .map((layer) => layer().filter((el): el is HTMLElement => el !== null))
    .filter((els) => els.some((el) => el.contains(target)))
    .reverse();

/**
 * ポップオーバー・メニューなどを、外側のクリックと閉じるキー（isCloseKey）で閉じる。
 * ref の要素（いくつか渡せば、そのどれか。ポップオーバーと開いたボタンなど）の中のクリックでは閉じない
 * （ウィンドウのドラッグ領域のクリックでも閉じるよう、開いている間はドラッグ領域を止める）。
 * 後から開いた層（ポップオーバーの中から開いたメニュー。body に出すので要素の上では外にある）の中のクリックも、外側とみなさない
 * （外側とみなすと、⚙ のポップオーバーの中のメニューの項目を押した時点でポップオーバーが閉じてメニューごと消え、選んだものが届かない）。
 * 埋め込みのページ（webview・iframe）の中を押したときも、外側のクリックとして閉じる（mousedown が届かないので、ピントがそこへ移ったことで見る）
 */
export function useDismiss(ref: RefObject<HTMLElement | null> | readonly RefObject<HTMLElement | null>[], onDismiss: () => void, options: DismissOptions) {
  const { enabled = true, outside = true, ignore, escape = "stop", isCloseKey } = options;
  const dismiss = useEffectEvent(onDismiss);
  const closeKey = useEffectEvent(isCloseKey);
  // いま渡されている要素（ほかの層の知らせの中からも読む。描く中では呼ばない）
  const currentElements = useEffectEvent(() => (Array.isArray(ref) ? ref : [ref as RefObject<HTMLElement | null>]).map((r) => r.current));

  useEffect(() => {
    if (!enabled) return;
    const elements: Layer = () => currentElements();
    layers.push(elements);
    const onDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      if (elements().some((el) => el?.contains(target))) return;
      if (ignore && target.closest?.(ignore)) return;
      if (insideLaterLayer(elements, target)) return;
      dismiss();
    };
    /** 外側の要素へ移ったか（中・後から開いた層の中なら閉じない） */
    const outsideOf = (target: Node) => !elements().some((el) => el?.contains(target)) && !insideLaterLayer(elements, target);
    // 埋め込みのページを押した: ピントがその要素へ移る（webview は focusin、iframe はこのウィンドウの blur のときに activeElement が iframe になる）
    const onFocusIn = (e: FocusEvent) => {
      if (isEmbeddedPage(e.target as Element | null) && outsideOf(e.target as Node)) dismiss();
    };
    const onBlur = () => {
      const active = document.activeElement;
      if (isEmbeddedPage(active) && outsideOf(active)) dismiss();
    };
    const onKey = (e: KeyboardEvent) => {
      if (!closeKey(e)) return;
      if (escape === "stop") {
        e.stopImmediatePropagation();
        // 開いている <dialog> の Esc（cancel）は伝えるのを止めても起きるので、既定の動きも止める
        // （大きく見た画像の右クリックのメニューを Esc で閉じると、画像のダイアログまで閉じてしまう）
        e.preventDefault();
      }
      dismiss();
    };
    if (outside) {
      window.addEventListener("mousedown", onDown);
      window.addEventListener("focusin", onFocusIn);
      window.addEventListener("blur", onBlur);
    }
    const release = outside ? holdDragRegions() : undefined;
    // "stop" はほかより先に受け取るため、捕捉フェーズで聞く
    const capture = escape === "stop";
    if (escape !== "none") window.addEventListener("keydown", onKey, capture);
    return () => {
      layers.splice(layers.indexOf(elements), 1);
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("focusin", onFocusIn);
      window.removeEventListener("blur", onBlur);
      window.removeEventListener("keydown", onKey, capture);
      release?.();
    };
  }, [enabled, outside, ignore, escape]);
}
