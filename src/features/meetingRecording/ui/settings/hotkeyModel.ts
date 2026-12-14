// 会議の録音を始める・止めるキーの覚え方（純粋な関数）: 押したキーを Electron の accelerator の形にする

/** 押したキー（KeyboardEvent のうち要るもの） */
export interface PressedKey {
  code: string;
  metaKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
}

/** 覚えた結果（ok なら accelerator、断るなら理由。修飾キーだけのときは null = 続きを待つ） */
export type HotkeyCapture = { ok: true; accelerator: string } | { ok: false; reason: string } | null;

const MODIFIER_CODES = /^(Meta|Control|Alt|Shift)(Left|Right)$|^CapsLock$|^Fn$/;

/**
 * キーの名前（位置で読む。⌥ と一緒に押すと key が ® などに変わるため）。英字・数字・F1〜F20 だけを受ける
 * （記号は配列で位置が変わり、メインの登録とずれるため）
 */
function keyNameOf(code: string): string | null {
  const letter = /^Key([A-Z])$/.exec(code);
  if (letter) return letter[1];
  const digit = /^Digit([0-9])$/.exec(code);
  if (digit) return digit[1];
  if (/^F([1-9]|1[0-9]|20)$/.test(code)) return code;
  return null;
}

/**
 * 押したキーを accelerator（Control+Option+Command+R）にする。ほかのアプリの上でも効くので、⌘・⌃・⌥ のうち 2 つ以上と一緒に押したキーだけを受ける
 * （1 つだと、ほかのアプリのいつものキーを奪いやすいため）
 */
export function hotkeyOfPress(e: PressedKey): HotkeyCapture {
  if (MODIFIER_CODES.test(e.code)) return null;
  const key = keyNameOf(e.code);
  if (key === null) return { ok: false, reason: "英字・数字・F キーを押してください" };
  const strong = [e.ctrlKey, e.altKey, e.metaKey].filter(Boolean).length;
  if (strong < 2) return { ok: false, reason: "⌃・⌥・⌘ のうち 2 つ以上と一緒に押してください" };
  const mods = [e.ctrlKey && "Control", e.altKey && "Option", e.shiftKey && "Shift", e.metaKey && "Command"].filter((m): m is string => typeof m === "string");
  return { ok: true, accelerator: [...mods, key].join("+") };
}
