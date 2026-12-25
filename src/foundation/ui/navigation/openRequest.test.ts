import assert from "node:assert/strict";
import { test } from "vitest";
import { startOpenRequest } from "./openRequest";

test("startOpenRequest: 始めたときと知らせのたびに引き、行き先があれば開く。やめたあとに届いた答えは開かない", async () => {
  const waiting: (string | null)[] = ["初め"];
  const opened: string[] = [];
  let ask = () => {};
  let listening = true;
  const stop = startOpenRequest(
    async () => waiting.shift() ?? null,
    (fn) => ((ask = fn), () => void (listening = false)),
    (target) => void opened.push(target),
  );
  await Promise.resolve();
  assert.deepEqual(opened, ["初め"]);
  ask();
  waiting.push("知らせのあと");
  ask();
  await Promise.resolve();
  assert.deepEqual(opened, ["初め", "知らせのあと"]);
  waiting.push("やめたあと");
  ask();
  stop();
  await Promise.resolve();
  assert.deepEqual([opened.length, listening], [2, false]);
});
