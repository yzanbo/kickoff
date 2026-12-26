import assert from "node:assert/strict";
import { test } from "vitest";
import { manualClock } from "@/foundation/core/testing/manualClock";
import { createWindowBoundsStore, MAX_PANES, parseWindowBounds, rememberBounds, rememberMain, WRITE_DELAY_MS, type WindowSnapshot } from "./windowBoundsStore";

const rect = { x: 10, y: 40, width: 1200, height: 820 };
const main = { bounds: { x: 0, y: 25, width: 1360, height: 880 }, maximized: false, fullScreen: false };

/** 書いた中身を覚える偽のファイル（fail = 書くと投げる） */
function setup(initial: string | null = null) {
  const clock = manualClock();
  const writes: string[] = [];
  const file = { fail: false };
  const store = createWindowBoundsStore({
    read: () => initial,
    write: (text) => {
      if (file.fail) throw new Error("EACCES");
      writes.push(text);
    },
    clock,
  });
  return { clock, writes, file, store };
}

const snapshot = (over: Partial<WindowSnapshot> = {}): WindowSnapshot => ({
  bounds: rect,
  normalBounds: rect,
  maximized: false,
  fullScreen: false,
  minimized: false,
  ...over,
});

test("書いた中身を次の起動で読み直す（メイン・欄ごと・ほかの別ウィンドウ）", () => {
  const first = setup();
  first.store.setMain(main);
  first.store.setPane("/popout/side", rect);
  first.store.setPopout({ ...rect, x: 300 });
  first.store.flush();
  assert.equal(first.writes.length, 1);
  const next = setup(first.writes[0]).store;
  assert.deepEqual(next.main(), main);
  assert.deepEqual(next.pane("/popout/side"), rect);
  assert.equal(next.pane("/popout/view?project=1"), null);
  assert.deepEqual(next.popout(), { ...rect, x: 300 });
});

test("壊れた・形の違う・版の違う中身は無視して、何も覚えていない様子で始める", () => {
  for (const text of [null, "", "{", "[]", "null", JSON.stringify({ version: 2, main }), JSON.stringify({ main })]) {
    const state = parseWindowBounds(text);
    assert.equal(state.main, null, String(text));
    assert.equal(state.popout, null);
    assert.equal(state.panes.size, 0);
  }
});

test("形の違うところだけを捨て、正しいところは使う", () => {
  const state = parseWindowBounds(
    JSON.stringify({
      version: 1,
      main: { bounds: { x: 0, y: 0, width: -5, height: 10 }, maximized: false, fullScreen: false },
      popout: { x: 1.5, y: 0, width: 100, height: 100 },
      panes: [{ key: "/popout/side", bounds: rect }, { key: "", bounds: rect }, { key: "/popout/sidebar" }, "x"],
    }),
  );
  assert.equal(state.main, null);
  assert.equal(state.popout, null);
  assert.deepEqual([...state.panes], [["/popout/side", rect]]);
});

test("続けて動かしている間は書かず、止まってからまとめて 1 回書く", async () => {
  const { clock, writes, store } = setup();
  for (let i = 0; i < 5; i++) {
    store.setPopout({ ...rect, x: i });
    await clock.advance(WRITE_DELAY_MS - 1);
  }
  assert.equal(writes.length, 0);
  await clock.advance(1);
  assert.equal(writes.length, 1);
  assert.deepEqual(setup(writes[0]).store.popout(), { ...rect, x: 4 });
});

test("同じ値では書かず、閉じたとき（flush）はすぐ書いて待ちを外す", async () => {
  const { clock, writes, store } = setup();
  store.setPane("/popout/side", rect);
  store.flush();
  assert.equal(writes.length, 1);
  assert.equal(clock.pending, 0);
  store.setPane("/popout/side", { ...rect });
  store.flush();
  await clock.advance(WRITE_DELAY_MS);
  assert.equal(writes.length, 1);
});

test("書けなくても落とさず、次に変わったときにまた書く", async () => {
  const { clock, writes, file, store } = setup();
  file.fail = true;
  store.setMain(main);
  await clock.advance(WRITE_DELAY_MS);
  assert.equal(writes.length, 0);
  file.fail = false;
  store.flush();
  assert.equal(writes.length, 1);
});

test("終了の片付けに入ったら書き切り、そのあと（隠す・閉じる）の変化は覚えない", async () => {
  const { clock, writes, store } = setup();
  store.setMain(main);
  store.finish();
  assert.equal(writes.length, 1);
  store.setMain({ ...main, fullScreen: true });
  store.flush();
  await clock.advance(WRITE_DELAY_MS);
  assert.equal(writes.length, 1);
  assert.deepEqual(store.main(), main);
});

test("隠して待つ間は変化を覚えず、戻したらまた覚える", async () => {
  const { writes, clock, store } = setup();
  store.setMain(main);
  store.pause(true);
  assert.equal(writes.length, 1);
  store.setMain({ ...main, fullScreen: true });
  await clock.advance(WRITE_DELAY_MS);
  assert.equal(writes.length, 1);
  assert.deepEqual(store.main(), main);
  store.pause(false);
  store.setMain({ ...main, maximized: true });
  await clock.advance(WRITE_DELAY_MS);
  assert.equal(writes.length, 2);
});

test("欄は上限を超えたら、長く動かしていないものから捨てる", () => {
  const { writes, store } = setup();
  for (let i = 0; i <= MAX_PANES; i++) store.setPane(`/popout/view?view=${i}`, rect);
  store.setPane("/popout/view?view=1", { ...rect, x: 1 });
  store.setPane("/popout/side", rect);
  store.flush();
  const next = setup(writes[0]).store;
  assert.equal(next.pane("/popout/view?view=0"), null);
  assert.equal(next.pane("/popout/view?view=2"), null);
  assert.deepEqual(next.pane("/popout/view?view=1"), { ...rect, x: 1 });
  assert.deepEqual(next.pane("/popout/side"), rect);
  assert.equal(parseWindowBounds(writes[0]).panes.size, MAX_PANES);
});

test("最大化・フルスクリーン・最小化の間は、前に覚えた通常の大きさを残す", () => {
  const wide = { x: 0, y: 25, width: 1440, height: 805 };
  const prev = { ...rect, x: 99 };
  assert.deepEqual(rememberBounds(prev, snapshot()), rect);
  assert.deepEqual(rememberBounds(prev, snapshot({ bounds: wide, maximized: true })), prev);
  assert.deepEqual(rememberBounds(prev, snapshot({ bounds: wide, fullScreen: true })), prev);
  assert.deepEqual(rememberBounds(null, snapshot({ bounds: wide, normalBounds: rect, maximized: true })), rect);
});

test("メインのウィンドウは最大化・フルスクリーンも覚え、最小化の間は前の様子のまま", () => {
  const wide = { x: 0, y: 25, width: 1440, height: 805 };
  assert.deepEqual(rememberMain(main, snapshot({ bounds: wide, maximized: true })), { ...main, maximized: true });
  assert.deepEqual(rememberMain(main, snapshot({ bounds: wide, fullScreen: true })), { ...main, fullScreen: true });
  assert.deepEqual(rememberMain({ ...main, maximized: true }, snapshot({ minimized: true, maximized: true })), { ...main, maximized: true });
  assert.deepEqual(rememberMain(null, snapshot({ minimized: true })), { bounds: rect, maximized: false, fullScreen: false });
  assert.deepEqual(rememberMain(main, snapshot()), { bounds: rect, maximized: false, fullScreen: false });
});
