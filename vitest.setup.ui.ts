// 画面のテストの組（ui）の準備（vitest.setup.ts の後ろに並べる。afterEach は後に登録したほうが先に動くので、グローバルを戻す前に外せる）。
// npm test は同じプロセスで続けて流すので、document に残したものを次のファイルへ渡さない
import { afterEach } from "vitest";
import { unmountAll } from "@/foundation/ui/testing/render";
import { installResizeObserver } from "@/foundation/ui/testing/resizeObserver";

installResizeObserver();
// jsdom にはない（位置は測れず、メディアの条件はどれも当てはまらないことにして、呼べるだけにする）
Element.prototype.scrollIntoView ??= () => {};
globalThis.matchMedia ??= (media) => Object.assign(new EventTarget(), { media, matches: false, onchange: null, addListener: () => {}, removeListener: () => {} }); // test-rules-ignore: jsdom の足りない所を、テストをまたいで補う

afterEach(async () => {
  await unmountAll();
  document.body.replaceChildren();
  for (const el of [document.documentElement, document.body]) for (const name of el.getAttributeNames()) el.removeAttribute(name);
  history.replaceState(null, "", "/");
});
