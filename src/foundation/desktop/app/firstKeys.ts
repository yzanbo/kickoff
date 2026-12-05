import type { Input } from "electron";
import type { AppMenuItemSpec } from "@shared/foundation/ipc";

// 入れ子の文書（Kickoff のブラウザのページ・ウィンドウの中の iframe）にピントがあっても、文書より先に受けるキーの判定（Electron に依らないのでテストする。
// 受けるのは appMenu.ts の before-input-event）。ページが使ったキーはページに渡すが、閉じる・終えるキーまで取られると Kickoff を閉じられなくなる（ふつうのブラウザも同じ）

/** ウィンドウを閉じる項目のキー（appMenuTemplate.ts の「ウィンドウを閉じる」と同じ） */
export const CLOSE_WINDOW_ACCELERATOR = "Shift+Command+W";
/** 終了の項目のキー（Electron の役割 quit の既定のキー） */
const QUIT_ACCELERATOR = "Command+Q";

/** 押したキー（before-input-event の Input のうち、見る所） */
export type KeyPress = Pick<Input, "key" | "code" | "meta" | "control" | "alt" | "shift">;

/** Electron のメニューのキーの名前 → KeyboardEvent の key（名前で書くキー。F1〜F24 は同じ名前） */
const KEY_NAMES: Record<string, string> = {
  Return: "Enter",
  Up: "ArrowUp",
  Down: "ArrowDown",
  Left: "ArrowLeft",
  Right: "ArrowRight",
  Space: " ",
  Plus: "+",
};

/**
 * 押したキーが、メニューのキーの書き方（"Shift+Command+W"。画面の menuAcceleratorOf が作る形）に合うか。修飾キーはちょうど同じ
 * （記号のキーは、Shift を書いていなければ Shift を問わない。出る文字で比べるため）。英字・数字は出る文字で比べ、⌥ つき（数字は ⇧ つきも）は
 * 出る文字が変わるのでキーの位置で比べる（画面のキーの書き方の code: と同じ決まり）
 */
export function matchesAccelerator(input: KeyPress, accelerator: string): boolean {
  const parts = accelerator.split("+");
  const name = parts.at(-1) ?? "";
  const mods = new Set(parts.slice(0, -1));
  const key = KEY_NAMES[name] ?? name;
  const symbol = key.length === 1 && !/[\p{L}\p{N}\s]/u.test(key);
  if (input.meta !== mods.has("Command") || input.control !== mods.has("Control") || input.alt !== mods.has("Alt")) return false;
  if (input.shift !== mods.has("Shift") && !(symbol && !mods.has("Shift"))) return false;
  if (/^[A-Z]$/.test(key)) return input.alt ? input.code === `Key${key}` : input.key.toLowerCase() === key.toLowerCase();
  if (/^[0-9]$/.test(key)) return input.alt || input.shift ? input.code === `Digit${key}` : input.key === key;
  return input.key === key;
}

/** 入れ子の文書より先に受けるもの: 画面の操作の項目（id）・ウィンドウを閉じる・終了 */
export type FirstKey = { item: string } | "closeWindow" | "quit";

/** 押したキーが、入れ子の文書より先に受けるキーなら、その受け手（first の項目のいまのキー → ウィンドウを閉じる → 終了の順に見る。なければ null） */
export function firstKeyOf(input: KeyPress, items: readonly AppMenuItemSpec[]): FirstKey | null {
  const item = items.find((i) => i.first && i.accelerators.some((a) => matchesAccelerator(input, a)));
  if (item) return { item: item.id };
  if (matchesAccelerator(input, CLOSE_WINDOW_ACCELERATOR)) return "closeWindow";
  if (matchesAccelerator(input, QUIT_ACCELERATOR)) return "quit";
  return null;
}
