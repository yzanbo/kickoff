// 画面のテスト（ui）で、入力欄に打つ
import { run } from "./render";

// 欄の中身を text に打ち替える（React は value の書き換えを自分で見張るので、要素のもとの setter で入れてから知らせる）
export const typeInto = (el: HTMLInputElement, text: string) =>
  run(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(el, text);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
