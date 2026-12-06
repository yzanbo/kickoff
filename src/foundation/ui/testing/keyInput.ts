// テストのキーの知らせと、押した所の要素の偽物（DOM のない所で、キーの判定と、文字を打つ欄の中か（isTextField）の見分けを確かめる）
import { vi } from "vitest";
import type { KeyInput } from "@/foundation/ui/lib/keys";

/** テストのキーの知らせ: mods に書いた修飾キーだけを押している（code は空・部品が先に受けていないのが既定。code・target も mods で渡す） */
export const keyInput = (key: string, mods: Partial<KeyInput & { defaultPrevented: boolean }> = {}): KeyInput & { defaultPrevented: boolean } => ({
  key,
  code: "",
  metaKey: false,
  ctrlKey: false,
  altKey: false,
  shiftKey: false,
  defaultPrevented: false,
  ...mods,
});

/** 要素の偽物（isTextField が見る、書ける要素か・EditContext で文字を受けるかだけを持つ） */
export class FakeElement {
  isContentEditable = false;
  editContext: object | null = null;
}
export class FakeInput extends FakeElement {}
export class FakeTextArea extends FakeElement {}

/** テストの間だけ、DOM の要素の型（HTMLElement・HTMLInputElement・HTMLTextAreaElement）を偽物にする（vi.stubGlobal なので、テストが終われば戻る） */
export function stubTextFields(): void {
  vi.stubGlobal("HTMLElement", FakeElement);
  vi.stubGlobal("HTMLInputElement", FakeInput);
  vi.stubGlobal("HTMLTextAreaElement", FakeTextArea);
}

/** 偽物の要素を、キーの知らせの target に渡す形に */
export const targetOf = (element: FakeElement): EventTarget => element as unknown as EventTarget;
