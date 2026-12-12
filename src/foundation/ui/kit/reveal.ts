// 外から指して開いたものを見せる: その要素までスクロールして、少しの間だけ光らせる（設定の項目・ショートカットの行・接続のカードなど。光り方はどこも同じ）

/** 光らせる長さ（ms） */
const FLASH_MS = 1600;
const TINT = "color-mix(in srgb, var(--accent) 22%, transparent)";
const RING = "color-mix(in srgb, var(--accent-bright) 45%, transparent)";
/** 光らせている間の見た目: 地を薄い緑にし、影で外へ 6px 広げ（余白のない欄でも文字が縁に接しない）、その外に細い輪（影と重ならないよう outline で描く。どちらも並びは動かさない） */
const LIT: Keyframe = { backgroundColor: TINT, boxShadow: `0 0 0 6px ${TINT}`, outlineStyle: "solid", outlineWidth: "2px", outlineOffset: "6px", outlineColor: RING };
/**
 * 光り方: 半ばまで保ってから戻す。地と影は終わりの値を書かず、要素のいまの値へ戻す（地や影を持つカードでも消えない）。
 * 輪は線の種類が途中で切り替わらないよう、終わりまで線のまま色だけを消す
 */
const FLASH_FRAMES: Keyframe[] = [
  { ...LIT, offset: 0 },
  { ...LIT, offset: 0.45 },
  { offset: 1, outlineStyle: "solid", outlineWidth: "2px", outlineOffset: "6px", outlineColor: "transparent" },
];

/** 要素を真ん中までスクロールして、少し光らせる */
export function revealElement(el: Element): void {
  el.scrollIntoView({ block: "center", behavior: "smooth" });
  el.animate(FLASH_FRAMES, { duration: FLASH_MS, easing: "ease-out" });
}

/** 描かれるのを待つ長さの上限（中身を読み込んでから描く欄があるため。それまでに出なければ何もしない） */
const WAIT_MS = 3000;

/**
 * selector に合う要素が root の中に描かれたら（もうあればすぐ）、1 回だけ revealElement する。
 * 返す関数で待つのをやめる（開いた画面を閉じたとき）
 */
export function revealWhenShown(selector: string, root: ParentNode & Node = document): () => void {
  const now = root.querySelector(selector);
  if (now) {
    revealElement(now);
    return () => {};
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  const observer = new MutationObserver(() => {
    const el = root.querySelector(selector);
    if (!el) return;
    stop();
    revealElement(el);
  });
  const stop = () => {
    observer.disconnect();
    clearTimeout(timer);
  };
  observer.observe(root, { childList: true, subtree: true });
  timer = setTimeout(stop, WAIT_MS);
  return stop;
}
