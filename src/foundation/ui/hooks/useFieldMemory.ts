import { useLayoutEffect, type RefObject } from "react";
import { blurOutcome, clampSelection, createFieldMemory, settleOutcome, type FieldFocusState, type FieldSelection } from "@/foundation/ui/lib/fieldMemory";
import { watchViewport } from "./useNearViewport";

/** 画面で使う覚え（画面を開いている間だけ。ウィンドウごと） */
const memory = createFieldMemory();

/** 見えているかの見張りの余白（スクロールで外に出ただけでは「隠れた」としない。display: none の間だけ見えていない） */
const SHOWN_MARGIN_PX = 100_000;

type TextField = HTMLTextAreaElement | HTMLInputElement;

const isShown = (el: Element) => el.isConnected && el.getClientRects().length > 0;
const isTextField = (el: EventTarget | null) => el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement || (el instanceof HTMLElement && el.isContentEditable);

const selectionOf = (el: TextField): FieldSelection => ({
  start: el.selectionStart ?? el.value.length,
  end: el.selectionEnd ?? el.value.length,
  direction: el.selectionDirection ?? "none",
  scrollTop: el.scrollTop,
});

/** 押す・打つ操作が終わって画面が描き変わったあとに 1 回呼ぶ（タブのボタンを押した → タブが替わった、を待つ）。返す関数でやめる */
function afterInteraction(run: () => void): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const events = ["click", "pointerup", "keyup"] as const;
  const done = () => {
    stop();
    // 押したボタンの処理（タブの切り替え）が描き終わってから見る
    timer = setTimeout(run, 0);
  };
  const stop = () => {
    for (const type of events) window.removeEventListener(type, done);
  };
  for (const type of events) window.addEventListener(type, done);
  return () => {
    stop();
    if (timer !== undefined) clearTimeout(timer);
  };
}

/** その鍵の欄を覚えから戻したばかりか（初めにピントを置く動き（文の終わりへ）が、戻したキャレットを上書きしないように） */
export const wasFieldRestored = (key: string): boolean => memory.wasRestored(key);

/**
 * 書く欄から離れて戻ったときに、ピントとキャレット（選択範囲）を戻す（チャット欄・質問の「その他」・拒否の理由など。鍵は欄ごとに決まる名前）。
 * 離れる = 欄が外れる（中央の画面・プロジェクト・タブを替えた）か、隠れる（裏のタブ・Activity の hidden）。その瞬間にピントがあったときだけ覚え、
 * 欄が出た・見えたときに戻す。ふつうにほかの欄・ボタンへピントを移した（欄は見えたまま）なら忘れる。窓が後ろに回っただけ（ほかのアプリが前）は離れたとしない。
 * 戻すのは要素の focus だけ（窓は前に出さない）。覚えは画面を開いている間だけで、開き直したあとは戻さない。key がなければ何もしない
 */
export function useFieldMemory(key: string | undefined, ref: RefObject<TextField | null>) {
  useLayoutEffect(() => {
    const el = ref.current;
    if (!key || !el) return;
    let state: FieldFocusState = document.activeElement === el ? "focused" : "none";
    let pending: FieldSelection | null = null;
    let cancelSettle = () => {};
    let retry = 0;

    const reset = () => {
      cancelSettle();
      state = "none";
      pending = null;
    };
    const leave = () => {
      const sel = state === "focused" ? selectionOf(el) : pending;
      if (state !== "none" && sel) memory.remember(key, sel);
      memory.settle(key);
      reset();
    };
    const restore = () => {
      if (!memory.has(key) || !isShown(el)) return;
      const sel = clampSelection(memory.take(key)!, el.value.length);
      el.focus({ preventScroll: true });
      el.setSelectionRange(sel.start, sel.end, sel.direction);
      el.scrollTop = sel.scrollTop;
    };
    const onFocus = () => {
      cancelSettle();
      state = "focused";
      pending = null;
    };
    const onBlur = (e: FocusEvent) => {
      const outcome = blurOutcome({ windowFocused: document.hasFocus(), shown: isShown(el), toField: isTextField(e.relatedTarget) });
      if (outcome === "keep") return;
      memory.settle(key);
      pending = selectionOf(el);
      state = "pending";
      if (outcome === "leave") return leave();
      if (outcome === "none") return reset();
      cancelSettle = afterInteraction(() => {
        const next = settleOutcome({ state, connected: el.isConnected, shown: isShown(el) });
        if (next === "leave") leave();
        else if (next === "none") reset();
      });
    };
    // 隠れた・見えた（外さずに隠すタブ・欄の hidden）。見えたときは、描き直しが終わって focus できるようになってから戻す
    const offShown = watchViewport(el, SHOWN_MARGIN_PX, (near) => {
      if (!near) {
        if (state !== "none") leave();
        return;
      }
      cancelAnimationFrame(retry);
      retry = requestAnimationFrame(restore);
    });
    // 文の欄の型の組だと focus の受け手の型が決まらないので、要素として受ける
    const target: HTMLElement = el;
    target.addEventListener("focus", onFocus);
    target.addEventListener("blur", onBlur);
    // 欄が出た（作り直した・Activity から戻った）
    restore();
    return () => {
      // 外れる・Activity で隠れる瞬間（まだ DOM にあり、ピントも残っている）
      if (document.activeElement === el) state = "focused";
      leave();
      cancelAnimationFrame(retry);
      offShown();
      target.removeEventListener("focus", onFocus);
      target.removeEventListener("blur", onBlur);
    };
  }, [key, ref]);
}
