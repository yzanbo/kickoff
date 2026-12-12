// 外から指して開いたものを見せる: その要素までスクロールして、少しの間だけ光らせる（設定の項目・ショートカットの行・接続のカードなど。光り方はどこも同じ）
import { useEffect, useEffectEvent, useRef, useState, type RefObject } from "react";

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

// 外から指して開いた画面で、頼まれた行を読み込み終えてから光らせる（⌘K の Docker のサービス・ゴミ箱の行）

export interface RevealRequestOptions<T> {
  /** 光らせる要素の selector（読み込み中なら undefined = 待つ・もうないものなら null = 画面を開くだけ） */
  find(wanted: T): string | null | undefined;
  /** 探す範囲（画面の中身） */
  root: RefObject<HTMLElement | null>;
  /** find が読む値（変わったら探し直す。読み込んだ一覧） */
  data: unknown;
  /** 頼みを受け取ったら呼ぶ（頼みを片付ける） */
  taken?: () => void;
}

/**
 * 頼まれたもの（request。新しい値が来るたびに 1 回）を受け取って覚え、読み込み終えたらその行までスクロールして光らせる。
 * 頼みは受け取ったらすぐ片付ける（taken）ので、部品の中に覚えておく
 */
export function useRevealRequest<T>(request: T | undefined, { find, root, data, taken }: RevealRequestOptions<T>): void {
  // 同じものをもう一度頼まれても光らせ直すよう、受け取るたびに新しい箱に入れる
  const [pending, setPending] = useState<{ wanted: T } | null>(null);
  const receive = useEffectEvent((wanted: T) => {
    setPending({ wanted });
    taken?.();
  });
  useEffect(() => {
    if (request !== undefined) receive(request);
  }, [request]);
  // 描かれるのを待っている間に画面を閉じたら、待つのをやめる
  const stop = useRef<() => void>(() => {});
  const apply = useEffectEvent((wanted: T) => {
    const selector = find(wanted);
    if (selector === undefined) return;
    setPending(null);
    const el = root.current;
    if (selector === null || !el) return;
    stop.current();
    stop.current = revealWhenShown(selector, el);
  });
  useEffect(() => {
    if (pending) apply(pending.wanted);
  }, [pending, data]);
  useEffect(() => () => stop.current(), []);
}
