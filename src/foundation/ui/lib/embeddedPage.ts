// 埋め込みのページ（埋め込みブラウザの webview・HTML のノートなどの iframe）の中を押したことを知る。
// 中を押しても、このページには mousedown も pointerdown も届かないので、ピントがその要素へ移ったことで見る

const isEmbeddedPage = (el: Element | null): el is HTMLElement => el instanceof HTMLElement && (el.tagName === "WEBVIEW" || el.tagName === "IFRAME");

/** 埋め込みのページへピントが移ったら、その要素を渡して fn を呼ぶ（外す関数を返す） */
export function onEmbeddedPageFocus(fn: (el: HTMLElement) => void): () => void {
  const check = (el: Element | null) => {
    if (isEmbeddedPage(el)) fn(el);
  };
  // webview は focusin、iframe はこのウィンドウの blur のときに activeElement が iframe になる
  const onFocusIn = (e: FocusEvent) => check(e.target instanceof Element ? e.target : null);
  const onBlur = () => check(document.activeElement);
  window.addEventListener("focusin", onFocusIn);
  window.addEventListener("blur", onBlur);
  return () => {
    window.removeEventListener("focusin", onFocusIn);
    window.removeEventListener("blur", onBlur);
  };
}
