import assert from "node:assert/strict";
import { test } from "vitest";
import { createOpenRequest } from "./openRequest";

function setup(windowExists: boolean) {
  const notified: number[] = [];
  let shown = 0;
  const request = createOpenRequest<string>({
    show: () => (shown++, windowExists),
    notify: () => void notified.push(shown),
  });
  return { request, notified, shown: () => shown };
}

test("ウィンドウを作ったばかりなら知らせず、読み込んだ画面が take で 1 回だけ引ける", () => {
  const { request, notified, shown } = setup(false);
  request.request("about");
  assert.equal(shown(), 1);
  assert.deepEqual(notified, []);
  assert.equal(request.take(), "about");
  assert.equal(request.take(), null);
});

test("ウィンドウがもうあれば知らせ、知らせのあとに引ける", () => {
  const { request, notified } = setup(true);
  request.request("board");
  assert.deepEqual(notified, [1]);
  assert.equal(request.take(), "board");
});

test("引かれる前に次を頼まれたら、新しいほうを渡す", () => {
  const { request } = setup(false);
  request.request("board");
  request.request("settings");
  assert.equal(request.take(), "settings");
  assert.equal(request.take(), null);
});
