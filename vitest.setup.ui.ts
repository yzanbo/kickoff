// 画面のテストの組（ui）の準備（vitest.setup.ts の後ろに並べる。afterEach は後に登録したほうが先に動くので、グローバルを戻す前に外せる）。
// npm test は同じプロセスで続けて流すので、document に残したものを次のファイルへ渡さない
import { afterEach, vi } from "vitest";
import { releaseHeldResponses } from "@/foundation/ui/testing/heldFetch";
import { unmountAll } from "@/foundation/ui/testing/render";
import { installResizeObserver } from "@/foundation/ui/testing/resizeObserver";

installResizeObserver();
// jsdom にはない（位置は測れず、メディアの条件はどれも当てはまらないことにして、呼べるだけにする）
Element.prototype.scrollIntoView ??= () => {};
globalThis.matchMedia ??= (media) => Object.assign(new EventTarget(), { media, matches: false, onchange: null, addListener: () => {}, removeListener: () => {} }); // test-rules-ignore: jsdom の足りない所を、テストをまたいで補う
// <dialog> は開く・閉じるだけ（ほかを押せなくするのは確かめられない）。本物の close の知らせは遅れて届くが、ここではすぐ届ける
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.open = true;
};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
  if (!this.open) return;
  this.open = false;
  this.dispatchEvent(new Event("close"));
};

afterEach(async () => {
  await unmountAll();
  // 片付けは本物の時計で待つ（偽の時計のままだと、下の待ちが終わらない）
  vi.useRealTimers();
  await releaseHeldResponses();
  document.body.replaceChildren();
  for (const el of [document.documentElement, document.body]) for (const name of el.getAttributeNames()) el.removeAttribute(name);
  history.replaceState(null, "", "/");
});
