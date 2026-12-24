import assert from "node:assert/strict";
import { test } from "vitest";
import type { ModelOption } from "@shared/ai/types";
import { FakeProvider } from "@/features/ai/core/testing";
import { turnUltracode } from "./ultracode";

const model = (value: string, efforts: ModelOption["efforts"]): ModelOption => ({ value, label: value, description: "", efforts, supports_auto_mode: true, supports_fast_mode: false });
const chat = { provider: "claude", ultracode: true, workflow_size: "small" } as const;

/** モデルの一覧を読んだ回数を数える偽のプロバイダー */
function providerWith(models: ModelOption[]) {
  const provider = new FakeProvider();
  let reads = 0;
  provider.models = async () => (reads++, models);
  return { provider, reads: () => reads };
}

test("対応しているモデルなら規模と一緒に効かせ、対応していなければ効かせない。一覧にないモデルは分からないまま効かせる", async () => {
  const { provider } = providerWith([model("opus", ["high", "xhigh"]), model("haiku", ["low"])]);
  assert.deepEqual(await turnUltracode(chat, "opus", provider), { size: "small", support: "supported" });
  assert.equal(await turnUltracode(chat, "haiku", provider), null);
  assert.deepEqual(await turnUltracode(chat, "claude-new-9", provider), { size: "small", support: "unknown" });
});

test("オフのチャットでは、モデルの一覧を読まない（作業の始まりを遅らせない）", async () => {
  const { provider, reads } = providerWith([model("opus", ["xhigh"])]);
  assert.equal(await turnUltracode({ ...chat, ultracode: false }, "opus", provider), null);
  assert.equal(reads(), 0);
});
