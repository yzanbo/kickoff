import assert from "node:assert/strict";
import { test } from "vitest";
import { PROVIDER_LABELS } from "@shared/settings/types";
import { cleanupTroubleLines } from "./cleanupTroublesText";

test("片付けられていない会話の知らせ: AI と理由ごとに 1 行、もう片方のデータが読めないときも 1 行。なければ出さない", () => {
  assert.deepEqual(cleanupTroubleLines({ stuck: [], background: [], sibling_since: null }), []);
  const lines = cleanupTroubleLines({ stuck: [{ provider: "gemini", reason: "unknown_answer", count: 5 }], background: [{ provider: "gemini", count: 3 }], sibling_since: "2026-12-01T00:00:00.000Z" });
  assert.equal(lines.length, 3);
  assert.match(lines[0], /もう片方の Kickoff/);
  assert.ok(lines[1].startsWith(`${PROVIDER_LABELS.gemini} の会話を 5 件片付けられていません（AI の CLI の答えから、消えたか確かめられません）`));
  assert.match(lines[2], /裏で使った .*を 3 件片付けられていません/);
});
