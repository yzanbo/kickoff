import assert from "node:assert/strict";
import { test } from "vitest";
import { createSerial } from "./serial";

/** 外から終わらせる仕事（終わる順を決めて確かめる） */
function deferred() {
  let finish!: () => void;
  const promise = new Promise<void>((resolve) => {
    finish = resolve;
  });
  return { promise, finish };
}

test("同じキーの仕事は前が終わってから始め、前が失敗しても次を流す。結果と失敗はそのまま返す", async () => {
  const serial = createSerial<string>();
  const order: string[] = [];
  const first = deferred();
  const a = serial("k", async () => {
    order.push("a 始め");
    await first.promise;
    order.push("a 終わり");
    return 1;
  });
  const b = serial("k", async () => {
    order.push("b");
    throw new Error("b の失敗");
  });
  const c = serial("k", async () => {
    order.push("c");
    return 3;
  });
  await Promise.resolve();
  assert.deepEqual(order, ["a 始め"]);
  first.finish();
  assert.equal(await a, 1);
  await assert.rejects(b, /b の失敗/);
  assert.equal(await c, 3);
  assert.deepEqual(order, ["a 始め", "a 終わり", "b", "c"]);
});

test("違うキーの仕事は待たない", async () => {
  const serial = createSerial<number>();
  const blocker = deferred();
  const order: string[] = [];
  const a = serial(1, async () => {
    await blocker.promise;
    order.push("1");
  });
  await serial(2, async () => void order.push("2"));
  assert.deepEqual(order, ["2"]);
  blocker.finish();
  await a;
  assert.deepEqual(order, ["2", "1"]);
});
