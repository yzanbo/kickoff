import type { Input } from "electron";
import type { TapKey } from "@shared/foundation/doubleTap";
import type { AppMenuSequenceKey } from "@shared/foundation/ipc";
import type { KeyPress } from "./firstKeys";

// 入れ子の文書（Kickoff のブラウザのページ・ウィンドウの中の iframe）で押した 2 回押すキーの判定（Electron に依らないのでテストする。受けるのは appMenu.ts の
// before-input-event）。2 つ続けるキーの 1 つ目は、1 回押しのキーと同じく文書が使わなかったときだけ戻すキーで画面に届く。画面が 2 つ目を待っている間だけ、
// 文書より先に受けて画面に渡す（ページの入力欄に文字を入れない。画面が 2 つ目を見分けて走らせる: foundation/ui/commands/keySequences.ts）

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

/** 2 つ目を待っている間に入れ子の文書で押したキーを、文書より先に受けて画面に渡す形（修飾キーだけのキーは渡さない = 待ち続ける。合わないキーも渡し、画面が捨てる） */
export const waitedKeyOf = (input: KeyPress): AppMenuSequenceKey | null => (MODIFIER_KEYS.has(input.key) ? null : sequenceKeyOf(input));

/** 修飾キー 2 回を数える知らせ（time はメインの時計のミリ秒。押す・離すのほかは null） */
export function tapKeyOfInput(input: Pick<Input, "type" | "key" | "isComposing" | "isAutoRepeat">, time: number): TapKey | null {
  if (input.type !== "keyDown" && input.type !== "keyUp") return null;
  return { type: input.type === "keyUp" ? "up" : "down", key: input.key, time, composing: input.isComposing, repeat: input.isAutoRepeat };
}
