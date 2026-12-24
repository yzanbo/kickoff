import assert from "node:assert/strict";
import { test } from "vitest";
import type { ModelOption } from "@shared/ai/types";
import { FakeProvider } from "@/features/ai/core/testing";
import { manualClock } from "@/foundation/core/testing/manualClock";
import { turnUltracode } from "./ultracode";

const model = (value: string, efforts: ModelOption["efforts"]): ModelOption => ({ value, label: value, description: "", efforts, supports_auto_mode: true, supports_fast_mode: false });
const chat = { provider: "claude", ultracode: true, workflow_size: "small" } as const;

const waiting = () => ({ clock: manualClock(), signal: new AbortController().signal });

/** モデルの一覧を読んだ回数を数える偽のプロバイダー */
function providerWith(models: ModelOption[]) {
  const provider = new FakeProvider();
  let reads = 0;
  provider.models = async () => (reads++, models);
  return { provider, reads: () => reads };
}

test("対応しているモデルなら規模と一緒に効かせ、対応していなければ効かせない。一覧にないモデルは分からないまま効かせる", async () => {
  const { provider } = providerWith([model("opus", ["high", "xhigh"]), model("haiku", ["low"])]);
  assert.deepEqual(await turnUltracode(chat, "opus", provider, waiting()), { size: "small", support: "supported" });
  assert.equal(await turnUltracode(chat, "haiku", provider, waiting()), null);
  assert.deepEqual(await turnUltracode(chat, "claude-new-9", provider, waiting()), { size: "small", support: "unknown" });
});

test("オフのチャットでは、モデルの一覧を読まない（作業の始まりを遅らせない）", async () => {
  const { provider, reads } = providerWith([model("opus", ["xhigh"])]);
  assert.equal(await turnUltracode({ ...chat, ultracode: false }, "opus", provider, waiting()), null);
  assert.equal(reads(), 0);
});

test("モデルの一覧が返らなければ、上限まで待って対応は分からないまま効かせる。作業を中断したら待たない", async () => {
  const provider = new FakeProvider();
  provider.models = () => new Promise(() => {});
  const clock = manualClock();
  const slow = turnUltracode(chat, "opus", provider, { clock, signal: new AbortController().signal });
  await clock.advance(10_000);
  assert.deepEqual(await slow, { size: "small", support: "unknown" });

  const quick = providerWith([model("opus", ["xhigh"])]).provider;
  assert.deepEqual(await turnUltracode(chat, "opus", quick, { clock, signal: new AbortController().signal }), { size: "small", support: "supported" });
  assert.equal(clock.pending, 0, "先に届いたら、待つタイマーを残さない");

  const abort = new AbortController();
  const cancelled = turnUltracode(chat, "opus", provider, { clock, signal: abort.signal });
  abort.abort();
  assert.deepEqual(await cancelled, { size: "small", support: "unknown" });
  assert.equal(clock.pending, 0, "待つタイマーを残さない");
});
