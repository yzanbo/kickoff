import fs from "node:fs/promises";
import path from "node:path";
import assert from "node:assert/strict";
import { test } from "vitest";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { keepRecorderLog, logsToDrop, recorderLogsDir } from "./recorderLogs";

test("logsToDrop は古い順に、残す数を超えた分だけを選ぶ", () => {
  const names = ["202612141540-b.log", "202612141530-a.log", "202612141550-c.log", "x.txt"];
  assert.deepEqual(logsToDrop(names, 2), ["202612141530-a.log"]);
  assert.deepEqual(logsToDrop(names, 5), []);
});

test("keepRecorderLog は recorder.log を logs/<id>.log に写し、ログがなければ何もしない", async () => {
  const folder = tempDir();
  await fs.mkdir(path.join(folder, "r1"));
  await fs.writeFile(path.join(folder, "r1", "recorder.log"), "起動\n");
  await keepRecorderLog(folder, "r1");
  await keepRecorderLog(folder, "missing");
  assert.equal(await fs.readFile(path.join(recorderLogsDir(folder), "r1.log"), "utf8"), "起動\n");
  assert.deepEqual(await fs.readdir(recorderLogsDir(folder)), ["r1.log"]);
});
