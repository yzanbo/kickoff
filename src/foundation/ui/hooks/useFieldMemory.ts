import { useLayoutEffect, type RefObject } from "react";
import { blurOutcome, causeOf, clampSelection, createFieldMemory, FIELD_SCOPE_ATTR, type FieldFocusState, type FieldSelection } from "@/foundation/ui/lib/fieldMemory";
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

/**
 * いま押している要素（押し始めてから離すまで）。ボタン・タブでない所（ピントを受けない要素）を押すとピントの移り先がないので、押した要素で外れた先を決める。
 * 押した瞬間（mousedown の既定の動き）にピントが外れるので、離したら消す（時間では消さない）
 */
let pressed: EventTarget | null = null;
let watchingPress = false;
function watchPress() {
  if (watchingPress) return;
  watchingPress = true;
  window.addEventListener("pointerdown", (e) => (pressed = e.target), true);
  for (const type of ["pointerup", "pointercancel"] as const) window.addEventListener(type, () => (pressed = null), true);
}

/** その鍵の欄を覚えから戻したばかりか（初めにピントを置く動き（文の終わりへ）が、戻したキャレットを上書きしないように） */
export const wasFieldRestored = (key: string): boolean => memory.wasRestored(key);

/**
 * 書く欄から離れて戻ったときに、ピントとキャレット（選択範囲）を戻す（チャット欄・質問の「その他」・拒否の理由など。鍵は欄ごとに決まる名前）。
 * 離れる = 欄が外れる（中央の画面・プロジェクト・タブを替えた）か、隠れる（裏のタブ・Activity の hidden）。その瞬間にピントがあったときだけ覚え、
 * 欄が出た・見えたときに戻す。ピントが外れた先（押した要素・移り先）が欄と同じ画面の入れ物（FIELD_SCOPE_ATTR の印）の中・ほかの書く欄なら忘れ、
 * 画面の外（タブの列・サイドバー）なら欄が外れる・隠れるまで待つ（その間にほかの書く欄に入った・画面の中を押したら忘れる）。ウィンドウが後ろに回っただけ（ほかのアプリが前）は離れたとしない。
 * 戻すのは要素の focus だけ（ウィンドウは前に出さない）。覚えは画面を開いている間だけで、開き直したあとは戻さない。key がなければ何もしない
 */
export function useFieldMemory(key: string | undefined, ref: RefObject<TextField | null>) {
  useLayoutEffect(() => {
    const el = ref.current;
    if (!key || !el) return;
    watchPress();
    // 欄と同じ画面の境目（いちばん近いパネルのタブのページ・プロジェクトの中央の画面。なければ画面全体）
    const scope = el.parentElement?.closest(`[${FIELD_SCOPE_ATTR}]`) ?? null;
    let state: FieldFocusState = document.activeElement === el ? "focused" : "none";
    let pending: FieldSelection | null = null;
    let retry = 0;

    // 画面の外を押してピントが外れたあと: ほかの書く欄にピントが入った・同じ画面の中を押したら（欄が見えたまま）、ふつうに移したとして忘れる
    const onFocusIn = (e: FocusEvent) => {
      if (e.target !== el && isTextField(e.target) && isShown(el)) reset();
    };
    const onPressIn = (e: PointerEvent) => {
      if (causeOf(scope, e.target as Node | null) === "inside" && isShown(el)) reset();
    };
    const stopPending = () => {
      document.removeEventListener("focusin", onFocusIn, true);
      document.removeEventListener("pointerdown", onPressIn, true);
    };
    const reset = () => {
      stopPending();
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
      stopPending();
      state = "focused";
      pending = null;
    };
    const onBlur = (e: FocusEvent) => {
      const to = (e.relatedTarget ?? pressed) as Node | null;
      const outcome = blurOutcome({ windowFocused: document.hasFocus(), shown: isShown(el), toField: isTextField(e.relatedTarget), cause: causeOf(scope, to) });
      if (outcome === "keep") return;
      memory.settle(key);
      pending = selectionOf(el);
      state = "pending";
      if (outcome === "leave") return leave();
      if (outcome === "none") return reset();
      // 画面の外を押した: 欄が外れる・隠れるまで待つ（読み込みを待つ画面に替わる間も、時間では決めない）
      document.addEventListener("focusin", onFocusIn, true);
      document.addEventListener("pointerdown", onPressIn, true);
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
