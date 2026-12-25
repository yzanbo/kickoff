import { useEffect, useEffectEvent, useRef, type KeyboardEvent as ReactKeyboardEvent, type RefObject } from "react";
import { onEmbeddedPageFocus } from "@/foundation/ui/lib/embeddedPage";
import { consumeKey } from "@/foundation/ui/lib/keys";
import { insideAbove, insideLayer, isTopLayer, openLayer, type Layer } from "@/foundation/ui/lib/overlays";
import { usePageVisible } from "./pageVisible";

interface DismissOptions {
  /** 箱の外にあっても中とみなす要素（箱を開いたボタン。押しても外側のクリックにせず、ボタンの側で開閉する） */
  anchor?: RefObject<HTMLElement | null>;
  /** false の間は何もしない（開いているときだけ有効にする） */
  enabled?: boolean;
  /**
   * 開いたまま、閉じるのを止めている間か（始めている・中から開いた確かめに答えているなど）。外側のクリックでも閉じるキーでも閉じない。
   * 後ろの画面には触れるので、そちらを触っている間の閉じるキーは後ろへ渡す（触っていなければ使い切る。待ちきれずに押したキーで、後ろで選んだものを外さないように）。
   * 重なりの順は保つ（enabled を false にして止めると、止め終えたときに、止めている間に出した ⌘K などの上とみなされ、裏のこちらが先に閉じる）
   */
  held?: boolean;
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
 * ポップオーバー・メニューなどの箱（box）を、外側のクリックと閉じるキー（isCloseKey）で閉じる。返り値の onKeyDown は、箱の要素に付ける。
 * 閉じるキーは、いちばん上に開いているもの 1 つだけが受け（isTopLayer）、ほかの Esc（後ろのポップオーバー・右の欄・選んだものを外すキーなど）には伝えない（1 回で 2 つ閉じないように。閉じるのを止めている間だけは、後ろへ渡すことがある。held）。
 * 箱の中で押したキーは、中の欄が先に使い（名前の書き直しをやめる・検索語を消す）、使わなければ箱の onKeyDown が受ける。箱の外で押したキーは、後ろのものより先に window の捕捉で受ける。
 * 箱と anchor の中のクリックでは閉じない（ウィンドウのドラッグ領域のクリックでも閉じるよう、開いている間はドラッグ領域を止める）。
 * 後から開いた層（ポップオーバーの中から開いたメニュー。body に出すので要素の上では外にある）・ダイアログ（確かめなど）の中のクリックも、外側とみなさない
 * （外側とみなすと、⚙ のポップオーバーの中のメニューの項目を押した時点でポップオーバーが閉じてメニューごと消え、選んだものが届かない。確かめに答えたあとの結果も見えない）。
 * 埋め込みのページ（webview・iframe）の中を押したときも、外側のクリックとして閉じる（mousedown が届かないので、ピントがそこへ移ったことで見る）。
 * 画面ごと隠れたとき（ほかのチャットへ移った・パネルを閉じた）も閉じる（残すと、戻ったときに前のメニューが古い場所に出る。body に出したものは、隠した画面の上に残る）
 */
export function useDismiss(box: RefObject<HTMLElement | null>, onDismiss: () => void, options: DismissOptions): { onKeyDown: (e: ReactKeyboardEvent<HTMLElement>) => void } {
  const { anchor, enabled = true, held = false, ignore, isCloseKey } = options;
  const pageVisible = usePageVisible();
  const closeKey = useEffectEvent(isCloseKey);
  /** 閉じる（止めている間は何もしない） */
  const dismiss = useEffectEvent(() => {
    if (!held) onDismiss();
  });
  // いま渡されている要素と、止めている間か（ほかの層の知らせの中からも読む。描く中では呼ばない）
  const currentElements = useEffectEvent(() => [box.current, anchor?.current ?? null]);
  const isHeld = useEffectEvent(() => held);
  /** 開いている間の自分の層（閉じている間は null） */
  const opened = useRef<Layer | null>(null);

  // 重なりの順と閉じるキー（開いている間はずっと持つ。止める・ignore が変わるたびに足し直すと、間に開いたものと順が入れ替わる）
  useEffect(() => {
    if (!enabled) return;
    const el = box.current;
    const layer: Layer = () => currentElements();
    /** 後ろの画面を触っているか（最後に押した・ピントが入った所。ピントの移らない行・余白を押すことも、押せなくなってピントが消えることもあるので、ピントだけでは決めない） */
    let behind = false;
    const onTouch = (e: Event) => {
      // 上に出したダイアログ・メニューの中は数えない（閉じたら、その前に触っていた所に戻る）
      if (!(e.target instanceof Node) || insideAbove(layer, e.target)) return;
      // 箱の中の、ピントを受けない所（説明の文・押せなくなったボタン）を押すと、箱を含む外側の枠にピントが入る。押した所のままにする
      if (e.type === "focusin" && e.target.contains(layer()[0])) return;
      behind = !insideLayer(layer, e.target);
    };
    const yieldsKey = () => isHeld() && behind;
    const closeLayer = openLayer(layer, { yieldsKey, dismiss: () => dismiss() });
    opened.current = layer;
    const onKey = (e: KeyboardEvent) => {
      // 殻が先に使ったキー（2 つ続けるキーの待ちをやめる Esc）では閉じない
      if (e.defaultPrevented || !closeKey(e) || !isTopLayer(layer) || yieldsKey()) return;
      // 箱の中で押したキーは、中の欄のあとに箱の onKeyDown が受ける
      if (e.target instanceof Node && layer()[0]?.contains(e.target)) return;
      e.stopImmediatePropagation();
      // 開いている <dialog> の Esc（cancel）は伝えるのを止めても起きるので、既定の動きも止める
      // （大きく見た画像の右クリックのメニューを Esc で閉じると、画像のダイアログまで閉じてしまう）
      e.preventDefault();
      dismiss();
    };
    // 後ろのものより先に受け取るため、捕捉フェーズで聞く
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("pointerdown", onTouch, true);
    window.addEventListener("focusin", onTouch, true);
    return () => {
      closeLayer();
      opened.current = null;
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("pointerdown", onTouch, true);
      window.removeEventListener("focusin", onTouch, true);
      // 要素が残っているのに見えないなら、画面ごと隠れた（Activity。部品を外したなら、もう文書にない）
      if (el?.isConnected && !el.checkVisibility()) dismiss();
    };
  }, [box, enabled]);

  // 部品は動いたまま画面だけが隠れた（パネルを閉じた・裏のスライドになった）
  // 残す: 画面が隠れたこと（外から決まる）を、開いているものを持つ側へ知らせる。閉じ方は持つ側ごとに違う
  useEffect(() => {
    if (enabled && !pageVisible) dismiss();
  }, [enabled, pageVisible]);

  const closesOutside = enabled && !held;
  useEffect(() => {
    if (!closesOutside) return;
    /** 外側か（箱・anchor と、後から開いた層・ダイアログの中は、外側とみなさない） */
    const outsideOf = (target: Node) => {
      const layer = opened.current;
      return layer !== null && !insideLayer(layer, target) && !insideAbove(layer, target);
    };
    const onDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      if (ignore && target.closest?.(ignore)) return;
      if (outsideOf(target)) dismiss();
    };
    window.addEventListener("mousedown", onDown);
    // 埋め込みのページの中を押した（mousedown は届かない）
    const offEmbedded = onEmbeddedPageFocus((el) => outsideOf(el) && dismiss());
    const release = holdDragRegions();
    return () => {
      window.removeEventListener("mousedown", onDown);
      offEmbedded();
      release();
    };
  }, [closesOutside, ignore]);

  return {
    onKeyDown: (e) => {
      // 中の欄が使ったキーでは閉じない
      if (e.defaultPrevented || !isCloseKey(e.nativeEvent) || !opened.current || !isTopLayer(opened.current)) return;
      consumeKey(e);
      if (!held) onDismiss();
    },
  };
}
