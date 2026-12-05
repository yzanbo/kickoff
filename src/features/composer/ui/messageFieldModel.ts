// 文を書く欄（MessageField）のキーの決まり（純粋関数。React に依存しない）
import { holdsKeyOf, matchKeyOf, type HeldModifiers, type KeyEntry, type KeyOverrides } from "@/foundation/ui/commands";
import type { KeyInput } from "@/foundation/ui/lib/keys";

/**
 * 欄のキー（キーの登録の一覧の項目。呼ぶ側が欄の意味に合わせて渡す: チャット欄は送る・いま・あとで、送信待ちの書き直しは保存・保存していま送る・やめる、
 * ほかの欄は決める・やめる）
 */
export interface FieldKeys {
  /** 送る・決める（どの欄にもある） */
  submit: KeyEntry;
  /** 「いま」で送る */
  now?: KeyEntry;
  /** 「あとで」で送る */
  later?: KeyEntry;
  /** やめる（やめる関数を渡したときだけ見る。なければパネルを閉じるキーに任せる） */
  cancel?: KeyEntry;
}

/** どれで送ったか（plain = 送るキー・送信ボタン / now・later = その送り方のキー。どう送るかは呼ぶ側が決める） */
export type SubmitHow = "plain" | "now" | "later";

/** 押したキーが送るキーなら、どれか（いま・あとでを先に見る。送るキーと同じキーなら、いま・あとでが勝つ）。送るキーでなければ null */
function submitHowOf(e: KeyInput, keys: FieldKeys): SubmitHow | null {
  if (keys.later && matchKeyOf(e, keys.later)) return "later";
  if (keys.now && matchKeyOf(e, keys.now)) return "now";
  return matchKeyOf(e, keys.submit) ? "plain" : null;
}

/** キーをどう扱ったか（submit = 送る。how はどのキーで送ったか・handled = 呼ぶ側か音声が扱った・cancel = やめる） */
export type FieldKeyAction = { kind: "submit"; how: SubmitHow } | { kind: "handled" | "cancel" } | null;

/**
 * 欄のキーを見る順:
 * 1. 録音中の送るキー（起こした文を入れてから送る。候補の一覧より先）
 * 2. 呼ぶ側（候補の一覧・前の発言の呼び出し。扱ったら true）
 * 3. 音声（録音の開始・停止・録音中のやめるキー。扱ったら true）
 * 4. 送るキー（日本語入力の変換を確定する Enter は送らない）
 * 5. やめるキー（やめる関数があるときだけ）
 */
export function fieldKeyAction(
  e: KeyInput,
  keys: FieldKeys,
  f: { recording: boolean; cancellable: boolean; caller: () => boolean; voice: () => boolean },
): FieldKeyAction {
  const how = submitHowOf(e, keys);
  if (f.recording && how) return { kind: "submit", how };
  if (f.caller() || f.voice()) return { kind: "handled" };
  if (how) return { kind: "submit", how };
  if (f.cancellable && keys.cancel && matchKeyOf(e, keys.cancel)) return { kind: "cancel" };
  return null;
}

/** 押している修飾キーを読み直す（どれも押していなければ null。前と同じ組なら前の値を返し、描き直さない） */
export function nextHeld(prev: HeldModifiers | null, e: HeldModifiers): HeldModifiers | null {
  if (!e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey) return null;
  if (prev && prev.metaKey === e.metaKey && prev.ctrlKey === e.ctrlKey && prev.altKey === e.altKey && prev.shiftKey === e.shiftKey) return prev;
  return { metaKey: e.metaKey, ctrlKey: e.ctrlKey, altKey: e.altKey, shiftKey: e.shiftKey };
}

/**
 * 押している修飾キーで光らせる送り方（「あとで」のキー・「いま」のキーの修飾キーをちょうど押しているとき。どれでもなければ undefined）。
 * どちらのキーも利用者が変えたら、変えたキーの修飾キーで光る（描く中では useKeyOverrides の値を渡す）
 */
export function heldSubmitHow(held: HeldModifiers | null, keys: FieldKeys, overrides?: KeyOverrides): "now" | "later" | undefined {
  if (held === null) return undefined;
  if (keys.later && holdsKeyOf(held, keys.later, overrides)) return "later";
  if (keys.now && holdsKeyOf(held, keys.now, overrides)) return "now";
  return undefined;
}

/** 欄の説明に添える「キー で〜」の並び（「Enter で保存・Esc でやめる」。キーのないものは省き、どれもなければ空の文字） */
export const keyHints = (hints: readonly (readonly [key: string | null, action: string])[], separator = "・"): string =>
  hints.flatMap(([key, action]) => (key ? [`${key} で${action}`] : [])).join(separator);
