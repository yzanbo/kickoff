import assert from "node:assert/strict";
import { test } from "vitest";
import type { AgentEvent } from "@shared/ai/turnEvents";
import { createCodexEffortTracker } from "./effort";

const track = (requested: string | null) => {
  const events: AgentEvent[] = [];
  const tracker = createCodexEffortTracker((e) => events.push(e));
  return { events, tracker: { opened: (level: string | null | undefined) => tracker.opened(level, requested), settingsUpdated: tracker.settingsUpdated } };
};

test("Codex の実際の深さ: 指定しないなら、開いた応答の値を残し、設定が変わったら新しい値を残す（同じ値は残さない）", () => {
  const { events, tracker } = track(null);
  tracker.opened("medium");
  tracker.settingsUpdated("medium");
  tracker.settingsUpdated("high");
  assert.deepEqual(events, [
    { type: "effort", level: "medium" },
    { type: "effort", level: "high" },
  ]);
});

test("Codex の実際の深さ: 指定したときは、開いた応答の値が指定と違えば前の設定なので残さず、変わった知らせを待つ", () => {
  const { events, tracker } = track("xhigh");
  tracker.opened("medium");
  assert.deepEqual(events, []);
  tracker.settingsUpdated("xhigh");
  assert.deepEqual(events, [{ type: "effort", level: "xhigh" }]);
  // 指定と同じなら、開いた応答の値をそのまま残す
  const same = track("low");
  same.tracker.opened("low");
  assert.deepEqual(same.events, [{ type: "effort", level: "low" }]);
});

test("Codex の実際の深さ: 値がない（深さを送らないモデル・古い app-server）・空白のみなら残さず、先行 settingsUpdated を上書きしない", () => {
  const { events, tracker } = track(null);
  tracker.opened(null);
  tracker.opened(undefined);
  tracker.settingsUpdated(null);
  tracker.settingsUpdated("   ");
  assert.deepEqual(events, []);

  // await 中に settingsUpdated が先行到着した場合、opened の古い値で上書きしない
  const aheadNull = track(null);
  aheadNull.tracker.settingsUpdated(" low ");
  aheadNull.tracker.opened("high");
  assert.deepEqual(aheadNull.events, [{ type: "effort", level: "low" }]);

  const aheadSame = track("high");
  aheadSame.tracker.settingsUpdated("low");
  aheadSame.tracker.opened("high");
  assert.deepEqual(aheadSame.events, [{ type: "effort", level: "low" }]);
});
