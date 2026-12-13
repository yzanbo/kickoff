import assert from "node:assert/strict";
import { test } from "vitest";
import { SeenItems } from "./seen";

const item = (id: number, title = `t${id}`) => ({ id, title });

test("最後に読んだもの: 連携先ごとに、読んだのが新しいものを先に返し、同じものは新しい値に替える", () => {
  const seen = new SeenItems<{ id: number; title: string }>((i) => String(i.id), 10);
  seen.add("a", [item(1), item(2)]);
  seen.add("b", [item(9)]);
  seen.add("a", [item(1, "直した")]);
  assert.deepEqual(seen.list("a"), [item(1, "直した"), item(2)]);
  assert.deepEqual(seen.list("b"), [item(9)]);
  assert.deepEqual(seen.list("none"), []);
  assert.deepEqual(seen.get("a", "2"), item(2));
  assert.equal(seen.get("b", "2"), undefined);
});

test("最後に読んだもの: 数の上限を超えたら、読んだのが古いものと古い連携先から捨てる", () => {
  const seen = new SeenItems<{ id: number; title: string }>((i) => String(i.id), 3, 2);
  seen.add("a", [item(1), item(2), item(3)]);
  seen.add("a", [item(4)]);
  assert.deepEqual(
    seen.list("a").map((i) => i.id),
    [4, 3, 2],
  );
  seen.add("b", [item(5)]);
  // a を読み直すと、b より新しい連携先になる
  seen.add("a", [item(2)]);
  seen.add("c", [item(6)]);
  assert.deepEqual(seen.list("b"), []);
  assert.deepEqual(
    seen.list("a").map((i) => i.id),
    [2, 4, 3],
  );
  assert.deepEqual(seen.list("c"), [item(6)]);
});
