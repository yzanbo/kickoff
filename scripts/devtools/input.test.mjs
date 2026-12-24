import assert from "node:assert/strict";
import { test, vi } from "vitest";
import { click } from "./input.mjs";

/** 測った場所と、押した結果を順に返す画面（押した場所を残す） */
function fakePage(answers) {
  const pressed = [];
  return {
    pressed,
    evaluate: async () => answers.shift(),
    send: async (_method, { type, x, y, clickCount }) => void (type === "mousePressed" && pressed.push([x, y, clickCount])),
  };
}

/** 押せる要素の偽物（tagName は、埋め込みのページの見分けに使う） */
const box = (tagName = "BUTTON") => {
  const el = { tagName, contains: (other) => other === el, scrollIntoView: () => {}, getBoundingClientRect: () => ({ x: 0, y: 0, width: 10, height: 10 }) };
  return el;
};

/** 押したら画面を読み込み直す印 */
const RELOAD = "reload";

/**
 * 渡された式を、偽物の window・document の上で本当に流す画面。lands は、押すたびに、押したことが届く要素（null は画面に届かない。
 * RELOAD は届いて画面が読み込み直される）。reached に、アプリまで届いた回を残す
 */
function livePage(el, lands) {
  const reached = [];
  const listeners = new Map();
  vi.stubGlobal("target", el);
  vi.stubGlobal("document", { elementFromPoint: () => el });
  vi.stubGlobal("requestAnimationFrame", (run) => run());
  vi.stubGlobal("window", { addEventListener: (type, fn) => listeners.set(type, fn), removeEventListener: (type) => listeners.delete(type) });
  let presses = 0;
  return {
    reached,
    listeners,
    evaluate: async (expression) => (0, eval)(expression),
    send: async (_method, { type }) => {
      if (type !== "mousePressed") return;
      const land = lands[presses];
      presses += 1;
      if (land === null) return;
      let stopped = false;
      listeners.get("pointerdown")({ type: "pointerdown", target: land === RELOAD ? el : land, preventDefault: () => {}, stopImmediatePropagation: () => (stopped = true) });
      if (!stopped) reached.push(presses);
      if (land === RELOAD) vi.stubGlobal("window", {});
    },
  };
}

test("押す瞬間に場所がずれて外したら、測り直して押す。当たれば 1 回で終わる", async () => {
  const moved = fakePage([{ x: 10, y: 40 }, "missed", { x: 10, y: 8 }, "hit"]);
  await click(moved, "el");
  assert.deepEqual(moved.pressed, [[10, 40, 1], [10, 8, 1]]);

  const still = fakePage([{ x: 5, y: 5 }, "hit"]);
  await click(still, "el", { times: 2 });
  assert.deepEqual(still.pressed, [[5, 5, 1], [5, 5, 2]]);
});

test("ほかの物に隠れていれば押さずに断り、動き続けて外し続ければ 5 回で断る", async () => {
  const hidden = fakePage([null]);
  await assert.rejects(click(hidden, "el"), /ほかの物に隠れています: el/);
  assert.deepEqual(hidden.pressed, []);

  const moving = fakePage(Array.from({ length: 20 }, (_, i) => (i % 2 === 0 ? { x: i, y: 0 } : "missed")));
  await assert.rejects(click(moving, "el"), /5 回とも外しました: el/);
  assert.equal(moving.pressed.length, 5);
});

test("外したときは、押したことをアプリに伝えずに押し直す。終わったら、見るのをやめる", async () => {
  const el = box();
  const page = livePage(el, [box(), el]);
  await click(page, "target");
  assert.deepEqual(page.reached, [2]);
  assert.equal(page.listeners.size, 0);
});

test("押したことが画面に届いていなければ、押せたことにせずに断る", async () => {
  const page = livePage(box(), [null]);
  await assert.rejects(click(page, "target"), /画面に届いていません: target/);
  assert.equal(page.listeners.size, 0);
});

test("埋め込みのページの中を押したとき（この画面には届かない）と、押して画面を読み込み直したときは、押せたことにする", async () => {
  await click(livePage(box("WEBVIEW"), [null]), "target");
  await click(livePage(box("IFRAME"), [null]), "target");

  const reloaded = livePage(box(), [RELOAD]);
  await click(reloaded, "target");
  assert.deepEqual(reloaded.reached, [1]);
});
