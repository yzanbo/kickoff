// キーを覚える欄・押したキーで探す欄で、2 回押すキーを受ける決まり（部品は useKeyCapture）。
// 修飾キーだけを 2 回押す（押す・離すを 2 回）と ⇧⇧ などに決める（見分け方は @shared/foundation/doubleTap。殻の判定と同じ）。
// ⌘・⌥・⌃ と一緒のキーを押したら SECOND_KEY_WAIT_MS だけ続きを待ち、その間に押したキーで 2 つ続けるキーにする（押さなければ 1 回押し。Enter ですぐ 1 回押し）。
// 待つのは 2 回押すキーを付けられる操作（どこでも効く・1〜9 をまとめない）と探す欄だけ（ほかは付けても断るので、待たせない）
import { comboOf, hasDigits, isCommand, isSequence, keySequence, splitCombo, type KeyCombo, type KeyEntry } from "@/foundation/ui/commands";
import { IS_MAC, isComposing, isModifierKey, type KeyInput } from "@/foundation/ui/lib/keys";
import type { CaptureStep } from "./keyCaptureModel";

/** 1 つ目を押してから続きを待つ時間（ミリ秒。欄の下の減っていく線も同じ長さ） */
export const SECOND_KEY_WAIT_MS = 1000;

/** その欄で 2 回押すキーを受けるか（entry が null なら探す欄） */
export const takesSequences = (entry: KeyEntry | null): boolean => entry === null || (isCommand(entry) && !hasDigits(entry));

/** 覚えたキーのあとに続きを待つなら、その 1 つ目（待たなければ null。2 つ続けるキーの 1 つ目にできるキーだけ） */
export function firstStepToWait(entry: KeyEntry | null, keys: readonly KeyCombo[]): KeyCombo | null {
  const [combo] = keys;
  if (!takesSequences(entry) || keys.length !== 1 || combo === undefined || isSequence(combo)) return null;
  return splitCombo(combo).mods.some((m) => m === "mod" || m === "ctrl" || m === "alt") ? combo : null;
}

/**
 * 続きを待っている間に押したキーの扱い: 修飾キーだけ・変換中は待ち続ける（hold）。Enter はすぐ 1 回押しに決め、Esc は何も変えずに閉じる。
 * ほかは 1 つ目に続けた 2 つ続けるキー（覚えられないキーは unknown）
 */
export function secondStep(e: KeyInput, first: KeyCombo, mac = IS_MAC): CaptureStep {
  if (isComposing(e) || isModifierKey(e)) return { kind: "hold", held: "" };
  const combo = comboOf(e, mac);
  if (combo === null) return { kind: "unknown" };
  if (combo === "Enter") return { kind: "set", keys: [first] };
  if (combo === "Escape") return { kind: "close" };
  return { kind: "set", keys: [keySequence(first, combo)] };
}
