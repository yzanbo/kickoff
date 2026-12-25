import assert from "node:assert/strict";
import { beforeEach, test, vi } from "vitest";
import { afterPress, pressedTarget, watchPress } from "./pointerPress";

// 見張りはウィンドウに 1 回だけ付くので、どのテストでも同じものを使う
const page = new EventTarget();
beforeEach(() => {
  vi.stubGlobal("window", page);
  watchPress();
});

const send = (type: string, props: object = {}) => page.dispatchEvent(Object.assign(new Event(type), props));
/** 済んだことを順に書く（click は離したのと同じ回に出る） */
async function orderOf(release: () => void): Promise<string[]> {
  const log: string[] = [];
  const waiting = afterPress().then(() => log.push("続き"));
  await Promise.resolve();
  log.push("離す");
  release();
  log.push("click");
  await waiting;
  return log;
}

test("afterPress: 押していなければ待たない。押していれば、離して click が済んでから続ける", async () => {
  await afterPress();
  send("pointerdown");
  assert.equal(pressedTarget(), page);
  assert.deepEqual(await orderOf(() => send("pointerup")), ["離す", "click", "続き"]);
  assert.equal(pressedTarget(), null);
});

test("afterPress: 取り消された・ウィンドウの外で離して押さずに戻ってきたときも続ける。押したまま動かす間は待つ", async () => {
  send("pointerdown");
  assert.deepEqual(await orderOf(() => send("pointercancel")), ["離す", "click", "続き"]);
  send("pointerdown");
  assert.deepEqual(
    await orderOf(() => {
      send("pointermove", { buttons: 1 });
      assert.equal(pressedTarget(), page);
      send("pointermove", { buttons: 0 });
    }),
    ["離す", "click", "続き"],
  );
  assert.equal(pressedTarget(), null);
});
