import assert from "node:assert/strict";
import { test } from "vitest";
import { isUsageLimitError, resetTimeOf } from "./usageLimit";

test("使用枠の上限: 失敗の文の見分けと、枠が戻る時刻（秒・ミリ秒）", () => {
  assert.equal(isUsageLimitError("Claude AI usage limit reached|1762240800"), true);
  assert.equal(isUsageLimitError("You've hit your limit · resets 3pm"), true);
  assert.equal(isUsageLimitError("API Error: Connection error."), false);
  assert.equal(isUsageLimitError(undefined), false);
  assert.equal(resetTimeOf(1762240800), "2025-11-04T07:20:00.000Z");
  assert.equal(resetTimeOf(1762240800000), "2025-11-04T07:20:00.000Z");
  assert.equal(resetTimeOf(undefined), null);
  assert.equal(resetTimeOf(0), null);
});

test("使用枠の上限: Claude Code の週・セッション・モデル別の枠の文に当たり、追加の使用枠・ファストモードの上限には当たらない", () => {
  for (const message of [
    "Claude Code returned an error result: You've hit your weekly limit · resets Dec 16 at 8pm (Asia/Tokyo)",
    "You've hit your session limit · resets 3pm",
    "You've hit your usage limit",
    "You've hit your Opus limit · resets Mon",
    "You've hit your Sonnet limit",
    "You've reached your Fable limit for this week. Switch models?",
  ]) {
    assert.equal(isUsageLimitError(message), true, message);
  }
  // 追加の使用枠（課金の上限）とファストモードの上限は、プランの枠が戻るのを待つものではない
  for (const message of ["You've hit your monthly spend limit. See Usage in Settings or switch models", "You've hit your channel's monthly spend limit.", "You've hit your fast limit"]) {
    assert.equal(isUsageLimitError(message), false, message);
  }
});
