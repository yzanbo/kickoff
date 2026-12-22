// 描いている入力欄の登録簿（下書きの残す先ごと）。外から入力欄にピントを移すのはここから（DOM のクラス名で探さない）
import { createContext, useContext, useEffect, type RefObject } from "react";
import { onEmbeddedPageFocus } from "@/foundation/ui/lib/embeddedPage";
import { screenOfChat } from "@/features/chat/ui";
import { chatComposerDraft, type ComposerDraft } from "./composerDraft";
import { createFocusWait } from "./focusWait";

type FieldRef = RefObject<HTMLTextAreaElement | null>;

const fields = new Map<string, Set<FieldRef>>();

/** 入力欄を描いている間だけ、その下書きの残す先に載せる（Composer が呼ぶ） */
export function useComposerField(draftId: string, ref: FieldRef) {
  useEffect(() => {
    let list = fields.get(draftId);
    if (!list) fields.set(draftId, (list = new Set()));
    list.add(ref);
    return () => {
      list.delete(ref);
      if (list.size === 0) fields.delete(draftId);
    };
  }, [draftId, ref]);
}

export interface FocusOptions {
  /** キャレットを文の終わりに置く（外から文を入れたあと） */
  end?: boolean;
  /** この要素の中の入力欄だけ（チャットの画面の中の欄） */
  within?: Element | null;
  /** 入力欄の枠を一瞬光らせる（外から文を入れたことに気づけるように。子チャットから渡した文） */
  flash?: boolean;
}

/** その下書きの、描いている入力欄（見えている欄を先に。within ならその要素の中だけ。なければ null） */
export function composerFieldOf(draft: ComposerDraft, within?: Element | null): HTMLTextAreaElement | null {
  const els = [...(fields.get(draft.id) ?? [])].flatMap((r) => (r.current?.isConnected && (!within || within.contains(r.current)) ? [r.current] : []));
  return els.find((e) => e.offsetParent !== null) ?? els[0] ?? null;
}

/** その下書きの入力欄にピントを移す（描き直して文が入ってから。見えている欄を先に） */
export function focusDraft(draft: ComposerDraft, { end = false, within, flash = false }: FocusOptions = {}) {
  requestAnimationFrame(() => {
    const el = composerFieldOf(draft, within);
    if (!el) return;
    el.focus();
    if (end) el.setSelectionRange(el.value.length, el.value.length);
    if (flash) flashFrame(el.closest<HTMLElement>(".composer"));
  });
}

/** その入力欄にピントを移し、キャレットを at に置いて枠を一瞬光らせる（描き直して文が入ってから） */
export function focusFieldAt(el: HTMLTextAreaElement, at: number) {
  requestAnimationFrame(() => {
    el.focus();
    el.setSelectionRange(at, at);
    flashFrame(el.closest<HTMLElement>(".composer"));
  });
}

/** 入力欄の枠を一瞬光らせる（Composer.css の .draft-added。光り終えたら外す） */
function flashFrame(frame: HTMLElement | null) {
  if (!frame) return;
  frame.classList.remove("draft-added");
  void frame.offsetWidth; // アニメーションをやり直すため
  frame.classList.add("draft-added");
  frame.addEventListener("animationend", () => frame.classList.remove("draft-added"), { once: true });
}

/** そのチャットの画面の入力欄にピントを移す（画面がこのウィンドウになければ何もしない） */
export function focusComposer(chatId: number, opts: Omit<FocusOptions, "within"> = {}) {
  const screen = screenOfChat(chatId);
  if (screen) focusDraft(chatComposerDraft(chatId), { ...opts, within: screen.root.current });
}

const waitFocus = createFocusWait({
  frame: (fn) => {
    const id = requestAnimationFrame(fn);
    return () => cancelAnimationFrame(id);
  },
  now: () => performance.now(),
  onUserInput: (fn) => {
    // キーを押したままの繰り返しは操作に数えない（行を ↵ で押して少し長く持っただけで、待つのをやめないように）
    const onKey = (e: KeyboardEvent) => !e.repeat && fn();
    window.addEventListener("pointerdown", fn, true);
    window.addEventListener("keydown", onKey, true);
    // 埋め込みのページの中を押した（pointerdown は届かない）
    const offEmbedded = onEmbeddedPageFocus(fn);
    return () => {
      window.removeEventListener("pointerdown", fn, true);
      window.removeEventListener("keydown", onKey, true);
      offEmbedded();
    };
  },
});

/**
 * これから画面を開くチャットの入力欄に、見えたらピントを移す（focusComposer は、画面がまだ描かれていないと何もしない）。
 * キャレットは動かさない（useFieldMemory が戻した位置を守る）。出てこない（読めなかった・書き直しの欄に替わっている）・待つ間に利用者がほかの操作をしたら、やめる
 */
export function focusComposerWhenShown(chatId: number): void {
  waitFocus(() => {
    const screen = screenOfChat(chatId);
    const el = screen ? composerFieldOf(chatComposerDraft(chatId), screen.root.current) : null;
    if (!el || el.offsetParent === null) return false;
    el.focus({ preventScroll: true });
    return document.activeElement === el;
  });
}

/** 入力欄の枠の中の上に置いたもの（定型文の列）から、文をキャレットの位置に入れる関数（Composer が配る。入力欄の外では null） */
const InsertContext = createContext<((text: string) => void) | null>(null);
export const ComposerInsertProvider = InsertContext.Provider;
export const useComposerInsert = (): ((text: string) => void) | null => useContext(InsertContext);
