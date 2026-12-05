import assert from "node:assert/strict";
import { test } from "vitest";
import { fakeAcpAgent } from "@/features/ai/core/testing/fakeStdioServer";
import { geminiProvider } from "./gemini/provider";
import { PlannedProvider } from "./planned";
import { realUsageFetchers } from "./usageFetchers";

const planned = () => ({ codex: new PlannedProvider("codex", "Codex", "codex"), copilot: new PlannedProvider("copilot", "Copilot", "copilot") });

test("Cursor は枠を返さず、公式の確認先を案内する", async () => {
  const usage = await realUsageFetchers({ ...planned(), gemini: new PlannedProvider("gemini", "Gemini", "agy") }).cursor();
  assert.equal(usage.provider, "cursor");
  assert.equal(usage.status, "unavailable");
  assert.deepEqual(usage.windows, []);
  assert.match(usage.message ?? "", /ダッシュボード/);
});

test("Gemini は agy の使用枠を読む（API キーで動かすなら起動せずに Google AI Studio を案内する）", async () => {
  let runs = 0;
  const gemini = geminiProvider({ spawn: fakeAcpAgent().spawn, authFor: async () => ({ mode: "api_key", apiKey: "k" }), runCommand: async () => (runs++, "") });
  const usage = await realUsageFetchers({ ...planned(), gemini }).gemini();
  assert.deepEqual([usage.provider, usage.status, runs], ["gemini", "unavailable", 0]);
  assert.match(usage.message ?? "", /Google AI Studio/);
});
