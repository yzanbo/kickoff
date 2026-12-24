import assert from "node:assert/strict";
import { test } from "vitest";
import { audioNameFor, recordingNotePath } from "./notePlace";

test("新しい録音の場所: 日時のフォルダに同じ名前のノート。フォルダがあれば、フォルダとノートの両方に -2・-3 を付ける。音声はノートと同じ名前", async () => {
  const at = new Date(2026, 11, 23, 10, 59);
  const taken = new Set<string>();
  const next = () => recordingNotePath(at, async (target) => taken.has(target));
  assert.equal(await next(), "_recordings/2026-12-23 10-59/2026-12-23 10-59.md");
  // フォルダに分ける前の形の録音が隣にあっても、ぶつからない
  taken.add("_recordings/2026-12-23 10-59.md");
  assert.equal(await next(), "_recordings/2026-12-23 10-59/2026-12-23 10-59.md");
  taken.add("_recordings/2026-12-23 10-59");
  assert.equal(await next(), "_recordings/2026-12-23 10-59-2/2026-12-23 10-59-2.md");
  taken.add("_recordings/2026-12-23 10-59-2");
  assert.equal(await next(), "_recordings/2026-12-23 10-59-3/2026-12-23 10-59-3.md");
  assert.equal(audioNameFor("_recordings/2026-12-23 10-59-2/2026-12-23 10-59-2.md", 0), "2026-12-23 10-59-2.m4a");
});
