// 手で頼んだ圧縮の記録（圧縮の知らせがないエージェントでは、終わりに Kickoff が出す）
import { test } from "vitest";
import assert from "node:assert/strict";
import type { AgentEvent } from "@shared/ai/turnEvents";
import { recorder } from "@/features/ai/core/providers/testing/contract";
import type { ProviderCallbacks } from "@/features/ai/core/providers/types";
import { manualCompaction } from "./compact";
import { createUpdateState, sessionUpdate } from "./updates";

function setup(usage: { used: number; size: number } | null) {
  const events: AgentEvent[] = [];
  const compacting: boolean[] = [];
  const cb: ProviderCallbacks = { ...recorder().cb, emit: (e) => events.push(e), compacting: (active) => compacting.push(active) };
  const state = createUpdateState([]);
  state.usage = usage;
  let clock = 1000;
  const compaction = manualCompaction(state, cb, () => clock);
  return { cb, events, compacting, state, compaction, advance: (ms: number) => (clock += ms) };
}

test("手での圧縮: 送るのは /compact の文だけ。終わったら前後の大きさとかかった時間の記録を出してから圧縮中を外す", () => {
  const t = setup({ used: 400_000, size: 1_048_576 });
  assert.deepEqual(t.compaction.blocks, [{ type: "text", text: "/compact" }]);
  assert.deepEqual(t.compacting, [true]);
  t.state.usage = { used: 30_000, size: 1_048_576 };
  t.advance(2500);
  t.compaction.finish("end_turn", ["goal", "compact"]);
  assert.deepEqual(t.events, [{ type: "compact", trigger: "manual", pre_tokens: 400_000, post_tokens: 30_000, duration_ms: 2500 }]);
  assert.deepEqual(t.compacting, [true, false]);
});

test("手での圧縮: 大きさが変わらない・分からなければ、いまの数だけを残す", () => {
  const same = setup({ used: 5000, size: 1_048_576 });
  same.compaction.finish("end_turn", ["compact"]);
  assert.deepEqual(same.events, [{ type: "compact", trigger: "manual", pre_tokens: 5000, duration_ms: 0 }]);
  const unknown = setup(null);
  unknown.compaction.finish("end_turn", ["compact"]);
  assert.deepEqual(unknown.events, [{ type: "compact", trigger: "manual", pre_tokens: 0, duration_ms: 0 }]);
});

test("手での圧縮: compact のコマンドを知らせていない・止めた・失敗したら記録を出さず、圧縮中だけ外す", () => {
  for (const [stop, commands] of [["end_turn", ["goal"]], ["cancelled", ["compact"]], ["refusal", ["compact"]]] as const) {
    const t = setup({ used: 5000, size: 1_048_576 });
    t.compaction.finish(stop, [...commands]);
    assert.deepEqual(t.events, [], `${stop} ${commands.join(",")}`);
    assert.deepEqual(t.compacting, [true, false]);
  }
});

test("手での圧縮: エージェントが圧縮の知らせ（compaction_update）で記録を出したら、終わりに重ねて出さない", () => {
  const t = setup({ used: 5000, size: 1_048_576 });
  t.state.manualCompact = true;
  sessionUpdate({ sessionUpdate: "compaction_update", compactionId: "c-1", status: "completed" }, t.cb, t.state);
  t.compaction.finish("end_turn", ["compact"]);
  assert.deepEqual(t.events, [{ type: "compact", trigger: "manual", pre_tokens: 5000 }]);
  assert.deepEqual(t.compacting, [true, false]);
});
