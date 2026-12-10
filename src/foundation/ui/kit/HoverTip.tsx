import "./HoverTip.css";
import { useLayoutEffect, useRef, useState } from "react";
import { useWindowEvent } from "@/foundation/ui/hooks/useWindowEvent";
import { placeFloating } from "@/foundation/ui/lib/floating";

/** 乗せてから出すまで（OS の title は 1 秒以上待つので、それより早く） */
const SHOW_DELAY_MS = 350;
/** 画面の端・ボタンとの間 */
const MARGIN = 8;

interface Tip {
  title?: string;
  /** 説明（空なら見出しとキーだけ） */
  text: string;
  /** ショートカットのキー（見出しの右に出す） */
  keys?: string;
  /** 出す向き（right = 要素の右。縦の列のアイコンのように、上に出すと隣を隠すもの） */
  side?: "right" | "left";
  anchor: DOMRect;
}

/**
 * マウスを乗せたときの説明（アプリ全体で 1 つ。App が置く）。data-tip（説明）と data-tip-title（見出し。省ける）・data-tip-keys（ショートカット。省ける）を付けた要素に
 * 乗せると、少し待ってその上（入らなければ下。data-tip-side="right" なら右、"left" なら左）に出す。OS の title より早く出て、見出しと説明を分けて読める。
 * ダイアログ（top layer）の上にも出るよう popover で出す。押した・キーを押した・スクロールした・離れたら消す
 */
export function HoverTip() {
  const ref = useRef<HTMLDivElement>(null);
  const [tip, setTip] = useState<Tip | null>(null);
  const target = useRef<Element | null>(null);
  const timer = useRef<number>(undefined);

  const hide = () => {
    window.clearTimeout(timer.current);
    target.current = null;
    setTip(null);
  };

  useWindowEvent(
    "pointerover",
    (e) => {
      const el = e.target instanceof Element ? e.target.closest("[data-tip]") : null;
      if (el === target.current) return;
      hide();
      if (!el) return;
      target.current = el;
      timer.current = window.setTimeout(() => {
        const text = el.getAttribute("data-tip") ?? "";
        const title = el.getAttribute("data-tip-title") ?? undefined;
        const keys = el.getAttribute("data-tip-keys") ?? undefined;
        // 説明のない文字のボタンも、キーがあればキーだけを出す
        if ((!text && !title && !keys) || !el.isConnected) return;
        setTip({
          title,
          text,
          keys,
          side: tipSideOf(el.getAttribute("data-tip-side")),
          anchor: el.getBoundingClientRect(),
        });
      }, SHOW_DELAY_MS);
    },
    true,
    true,
  );
  // 要素から出た（中の子へ移っただけなら消さない）
  useWindowEvent(
    "pointerout",
    (e) => {
      const next = e.relatedTarget instanceof Node ? e.relatedTarget : null;
      if (target.current && !(next && target.current.contains(next))) hide();
    },
    true,
    true,
  );
  useWindowEvent("pointerdown", hide, true, true);
  useWindowEvent("keydown", hide, true, true);
  useWindowEvent("scroll", hide, true, true);
  useWindowEvent("blur", hide);

  // 出したら大きさを測って、ボタンの上（入らなければ下）の真ん中に置き、画面の中に収める（data-tip-side があれば横の、縦の真ん中）
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (!tip) {
      if (el.matches(":popover-open")) el.hidePopover();
      return;
    }
    if (!el.matches(":popover-open")) el.showPopover();
    const { width, height } = el.getBoundingClientRect();
    const { left, top } = placeFloating({ anchor: tip.anchor, side: tip.side ?? "above", align: "center", gap: MARGIN }, { width, height }, { width: window.innerWidth, height: window.innerHeight }, MARGIN);
    el.style.top = `${top}px`;
    el.style.left = `${left}px`;
  }, [tip]);

  return (
    <div ref={ref} popover="manual" className="hover-tip floating" role="tooltip">
      {(tip?.title || tip?.keys) && (
        <span className="hover-tip-head">
          {tip.title && <strong className="hover-tip-title">{tip.title}</strong>}
          {tip.keys && <kbd className="hover-tip-keys">{tip.keys}</kbd>}
        </span>
      )}
      {tip?.text && <span className="hover-tip-text">{tip.text}</span>}
    </div>
  );
}

/** 横に出す向き（左にある縦の列のアイコンは右、右端の縦の列のアイコンは左。なければ上下） */
const tipSideOf = (raw: string | null): "right" | "left" | undefined => (raw === "right" || raw === "left" ? raw : undefined);

/**
 * 文の終わりの括弧書きを説明に、その前を見出しに分ける（「状態（作業中…）で分ける（押すたびに…）」は見出しが「状態（作業中…）で分ける」。
 * 最初の括弧で切ると、説明が「…）で分ける（押すたびに…」と崩れるため）。終わりが括弧書きでなければ・見出しか説明が空なら null
 */
function splitTrailingNote(label: string): { title: string; note: string } | null {
  if (!label.endsWith("）")) return null;
  let depth = 0;
  for (let i = label.length - 1; i >= 0; i--) {
    if (label[i] === "）") depth++;
    else if (label[i] === "（" && --depth === 0) return i > 0 && i < label.length - 2 ? { title: label.slice(0, i), note: label.slice(i + 1, -1) } : null;
  }
  return null;
}

/**
 * 「名前（説明）」の形の文を、見出しと説明に分けて data-tip の属性にする（アイコンだけの選択肢・ボタンの label をそのまま使う）。
 * 終わりが括弧書きでなければ全体を説明にする。keys（ショートカット）を渡したときは、括弧書きがなければ全体を見出しにして、その右にキーを出す
 */
export function tipProps(label: string, keys?: string): { "data-tip": string; "data-tip-title"?: string; "data-tip-keys"?: string } {
  const split = splitTrailingNote(label);
  if (split) return { "data-tip-title": split.title, "data-tip": split.note, ...(keys && { "data-tip-keys": keys }) };
  return keys ? { "data-tip-title": label, "data-tip": "", "data-tip-keys": keys } : { "data-tip": label };
}
