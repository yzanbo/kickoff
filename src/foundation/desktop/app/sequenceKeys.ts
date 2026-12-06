import type { Input } from "electron";
import type { TapKey } from "@shared/foundation/doubleTap";
import type { AppMenuSequenceKey, AppMenuSequenceKeys } from "@shared/foundation/ipc";
import { matchesAccelerator, type KeyPress } from "./firstKeys";

// 入れ子の文書（Kickoff のブラウザのページ・ウィンドウの中の iframe）で押した 2 回押すキーの判定（Electron に依らないのでテストする。受けるのは appMenu.ts の
// before-input-event）。画面の文書のキーは画面が捕捉の段階でほかより先に受けるので、入れ子の文書でも同じく文書より先に受けて画面に渡す
// （画面が 1 つ目・2 つ目を見分けて走らせる: foundation/ui/commands/keySequences.ts）

/** 修飾キーだけのキー（2 つ目を待っている間に押しても待ち続ける。画面の isModifierKey と同じ並び） */
const MODIFIER_KEYS = new Set(["Shift", "Meta", "Control", "Alt", "AltGraph", "CapsLock", "Fn", "FnLock", "OS", "Hyper", "Super", "Symbol", "SymbolLock", "NumLock", "ScrollLock"]);

/** 画面に渡すキーの形（画面の KeyboardEvent の名前にそろえる） */
const sequenceKeyOf = (input: KeyPress): AppMenuSequenceKey => ({
  key: input.key,
  code: input.code,
  metaKey: input.meta,
  ctrlKey: input.control,
  altKey: input.alt,
  shiftKey: input.shift,
});

/**
 * 入れ子の文書で押したキーを、文書より先に受けて画面に渡すなら、その形（渡さなければ null）: そのウィンドウが 2 つ目を待っていれば修飾キーだけのキーのほかすべて
 * （合わないキーも、画面が捨てる）。待っていなければ、2 つ続けるキーの 1 つ目に合うキー
 */
export function nestedSequenceKey(input: KeyPress, sequences: AppMenuSequenceKeys, waiting: boolean): AppMenuSequenceKey | null {
  if (waiting) return MODIFIER_KEYS.has(input.key) ? null : sequenceKeyOf(input);
  return sequences.firstSteps.some((step) => matchesAccelerator(input, step)) ? sequenceKeyOf(input) : null;
}

/** 修飾キー 2 回を数える知らせ（time はメインの時計のミリ秒。押す・離すのほかは null） */
export function tapKeyOfInput(input: Pick<Input, "type" | "key" | "isComposing" | "isAutoRepeat">, time: number): TapKey | null {
  if (input.type !== "keyDown" && input.type !== "keyUp") return null;
  return { type: input.type === "keyUp" ? "up" : "down", key: input.key, time, composing: input.isComposing, repeat: input.isAutoRepeat };
}
