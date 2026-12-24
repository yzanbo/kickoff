import { test } from "vitest";
import assert from "node:assert/strict";
import { PROVIDER_IDS } from "@shared/settings/types";
import { PROVIDERS, providerCan, type ProviderCapability } from "@shared/ai/providers";
import { fakeClaudeSdk } from "@/features/ai/core/testing/fakeClaudeSdk";
import { fakeCopilotClient } from "@/features/ai/core/testing/fakeCopilotClient";
import { fakeAcpAgent, fakeCodexServer } from "@/features/ai/core/testing/fakeStdioServer";
import { ClaudeProvider } from "@/features/ai/core/providers/claude/provider";
import { CodexProvider } from "@/features/ai/core/providers/codex/provider";
import { CopilotProvider } from "@/features/ai/core/providers/copilot/provider";
import { cursorProvider } from "@/features/ai/core/providers/cursor/provider";
import { geminiProvider } from "@/features/ai/core/providers/gemini/provider";
import { PlannedProvider } from "@/features/ai/core/providers/planned";
import type { AgentProvider } from "@/features/ai/core/providers/types";
import { canAsk } from "./ask";
import { capabilitiesOf, hasCapability } from "./capability";

/** メソッドがあることで決まる「できる」と、そのメソッドの名前 */
const METHOD_OF: Partial<Record<ProviderCapability, keyof AgentProvider>> = {
  fork: "fork",
  subagent_log: "subagentLog",
  commands: "commands",
  models: "models",
  ask: "ask",
  login: "login",
  sessions: "sessions",
  effort_default: "effortDefault",
};

const realProviders = (): AgentProvider[] => [
  new ClaudeProvider({ sdk: fakeClaudeSdk().sdk, executable: "claude" }),
  new CodexProvider({ spawn: fakeCodexServer().spawn }),
  geminiProvider({ spawn: fakeAcpAgent().spawn }),
  new CopilotProvider({ clientFactory: fakeCopilotClient().factory }),
  cursorProvider({ spawn: fakeAcpAgent().spawn }),
];

test("本物の実装のメソッドと、表のメソッドの「できる」は食い違わない", () => {
  const providers = realProviders();
  assert.deepEqual(providers.map((p) => p.id), [...PROVIDER_IDS]);
  for (const provider of providers) {
    for (const [capability, method] of Object.entries(METHOD_OF) as [ProviderCapability, keyof AgentProvider][]) {
      assert.equal(provider[method] !== undefined, providerCan(provider.id, capability), `${provider.id} の ${capability}`);
    }
  }
});

test("できることは本物の実装なら表のとおり、対応予定の AI は空", () => {
  for (const provider of realProviders()) assert.deepEqual(capabilitiesOf(provider), [...PROVIDERS[provider.id].capabilities].sort((a, b) => order(a) - order(b)));
  const planned = new PlannedProvider("copilot", "GitHub Copilot", "copilot");
  assert.deepEqual(capabilitiesOf(planned), []);
  assert.equal(hasCapability(planned, "ask"), false);
});

test("1 回だけ聞けるか: コアの canAsk と画面が読む capabilities の ask は同じ値（対応予定・ask のない AI はどちらも聞けない）", () => {
  const planned = new PlannedProvider("cursor", "Cursor", "cursor-agent");
  const withoutAsk = Object.assign(new ClaudeProvider({ sdk: fakeClaudeSdk().sdk, executable: "claude" }), { ask: undefined });
  for (const provider of [...realProviders(), planned, withoutAsk]) assert.equal(canAsk(provider), capabilitiesOf(provider).includes("ask"), provider.id);
  assert.equal(canAsk(planned), false);
  assert.equal(canAsk(withoutAsk), false);
  assert.equal(canAsk(undefined), false);
});

const order = (c: ProviderCapability) => (["fork", "subagent_log", "commands", "models", "ask", "login", "sessions", "effort_default", "sandbox_off", "sandbox_diagnostics", "switch", "any_model", "fast_mode", "ultracode", "plan_usage", "pay_as_you_go", "credits", "actual_effort", "claude_code_tools", "wrapped_sandbox", "auto_pre_compact", "auto_compact_window", "plan_approval", "workplace_resume", "mcp_stop_each", "mcp_status", "mcp_reconnect"] as const).indexOf(c);
