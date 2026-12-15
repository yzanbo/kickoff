// Claude Code（Agent SDK）プローブの単体テスト（偽の SDK + 実仮 HTTP MCP サーバー）
import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { onTestFinished, test, vi } from "vitest";
import { fakeClaudeSdk } from "@/features/ai/core/testing/fakeClaudeSdk";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { runClaudeProbe } from "./claude";
import { startProbeServer, type ProbeServer } from "./server";
import {
  CORE_SERVER_NAME,
  EXTERNAL_SERVER_NAME,
  PROBE_MANUAL_TOOL,
  PROBE_OPEN_NOTE,
  PROBE_SHOW_VISUAL,
} from "./types";
import { EXPECTED_OPEN_NOTE, EXPECTED_SHOW_VISUAL } from "./verify";

async function callRealProbeMcp(server: ProbeServer, serverName: string, toolName: string, args: Record<string, unknown>): Promise<string> {
  const endpoint = serverName === CORE_SERVER_NAME ? server.coreEndpoint : server.externalEndpoint;
  const transport = new StreamableHTTPClientTransport(new URL(endpoint.url), { requestInit: { headers: endpoint.headers } });
  const client = new Client({ name: "fake-claude-mcp", version: "1.0.0" });
  await client.connect(transport);
  try {
    const res = await client.callTool({ name: toolName, arguments: args });
    const first = Array.isArray(res.content) ? (res.content[0] as { text?: string } | undefined) : undefined;
    return first?.text ?? "";
  } finally {
    await client.close();
  }
}

test("claude プローブ: 正常系（設定・env・allowedTools・PreToolUse・canUseTool・visual_id 往復・計画モード）", async () => {
  vi.stubEnv("ANTHROPIC_API_KEY", "sk-ant-should-be-dropped");
  const server = await startProbeServer();
  onTestFinished(() => server.close());
  const cwd = tempDir({ real: true });

  const fake = fakeClaudeSdk();
  let queryIndex = 0;
  fake.onQuery = async (q) => {
    queryIndex += 1;
    q.emit({ type: "system", subtype: "init", session_id: `s-${queryIndex}`, model: "claude-sonnet-test", permissionMode: q.options.permissionMode ?? "default" });
    if (queryIndex === 1) {
      const showTool = `mcp__${CORE_SERVER_NAME}__${PROBE_SHOW_VISUAL}`;
      const openTool = `mcp__${CORE_SERVER_NAME}__${PROBE_OPEN_NOTE}`;
      await q.hook("PreToolUse", { tool_name: showTool, tool_input: { ...EXPECTED_SHOW_VISUAL }, tool_use_id: "tu-1" });
      q.emit({ type: "assistant", uuid: "a-1", message: { content: [{ type: "tool_use", id: "tu-1", name: showTool, input: { ...EXPECTED_SHOW_VISUAL } }] } });
      const showText = await callRealProbeMcp(server, CORE_SERVER_NAME, PROBE_SHOW_VISUAL, { ...EXPECTED_SHOW_VISUAL });
      q.emit({ type: "user", uuid: "u-1", message: { role: "user", content: [{ type: "tool_result", tool_use_id: "tu-1", content: showText, is_error: false }] } });

      await q.hook("PreToolUse", { tool_name: openTool, tool_input: { ...EXPECTED_OPEN_NOTE }, tool_use_id: "tu-2" });
      q.emit({ type: "assistant", uuid: "a-2", message: { content: [{ type: "tool_use", id: "tu-2", name: openTool, input: { ...EXPECTED_OPEN_NOTE } }] } });
      const openText = await callRealProbeMcp(server, CORE_SERVER_NAME, PROBE_OPEN_NOTE, { ...EXPECTED_OPEN_NOTE });
      q.emit({ type: "user", uuid: "u-2", message: { role: "user", content: [{ type: "tool_result", tool_use_id: "tu-2", content: openText, is_error: false }] } });
    } else if (queryIndex === 2) {
      const manualTool = `mcp__${CORE_SERVER_NAME}__${PROBE_MANUAL_TOOL}`;
      q.emit({ type: "assistant", uuid: "a-3", message: { content: [{ type: "tool_use", id: "tu-3", name: manualTool, input: { reason: "approval-check" } }] } });
      const decision = (await q.canUseTool(manualTool, { reason: "approval-check" })) as { behavior: string };
      assert.equal(decision.behavior, "deny");
    } else if (queryIndex === 3) {
      const extTool = `mcp__${EXTERNAL_SERVER_NAME}__${PROBE_OPEN_NOTE}`;
      q.emit({ type: "assistant", uuid: "a-4", message: { content: [{ type: "tool_use", id: "tu-4", name: extTool, input: { path: "external/check.md" } }] } });
      const decision = (await q.canUseTool(extTool, { path: "external/check.md" })) as { behavior: string };
      assert.equal(decision.behavior, "deny");
    } else if (queryIndex === 4) {
      const extTool = `mcp__${EXTERNAL_SERVER_NAME}__${PROBE_OPEN_NOTE}`;
      const decision = (await q.canUseTool(extTool, { path: "external/plan.md" })) as { behavior: string };
      assert.equal(decision.behavior, "deny");
    }
    q.finish({ result: "done" });
  };

  const result = await runClaudeProbe(
    server,
    { cwd, model: null, timeoutMs: 10_000, signal: new AbortController().signal },
    { query: fake.sdk.query, executable: "/fake/claude", cliVersion: "2.1.0" },
  );

  assert.equal(result.status, "ok");
  assert.equal(result.cases.length, 4);
  const firstOpts = fake.queries[0].options;
  assert.deepEqual(firstOpts.settingSources, []);
  assert.equal(firstOpts.persistSession, false);
  assert.equal((firstOpts as Record<string, unknown>).mcpServersDelivery, "initialize");
  assert.equal(firstOpts.env?.ANTHROPIC_API_KEY, undefined);
  assert.equal(firstOpts.env?.CLAUDE_CODE_DISABLE_AUTO_MEMORY, "1");
  assert.deepEqual(firstOpts.allowedTools, [`mcp__${CORE_SERVER_NAME}__${PROBE_SHOW_VISUAL}`, `mcp__${CORE_SERVER_NAME}__${PROBE_OPEN_NOTE}`]);
  assert.equal(result.cases[0].rawSummary.visualId, "v-prb00001");
  assert.equal(result.cases[3].rawSummary.stopMechanism, "canUseTool_deny");
});

test("claude プローブ: tool_result の visual_id 欠落・破損や is_error で判定 NG になる", async () => {
  const server = await startProbeServer();
  onTestFinished(() => server.close());
  const cwd = tempDir({ real: true });

  const fake = fakeClaudeSdk();
  let queryIndex = 0;
  fake.onQuery = async (q) => {
    queryIndex += 1;
    q.emit({ type: "system", subtype: "init", model: "claude-sonnet-test", permissionMode: q.options.permissionMode ?? "default" });
    if (queryIndex === 1) {
      const showTool = `mcp__${CORE_SERVER_NAME}__${PROBE_SHOW_VISUAL}`;
      const openTool = `mcp__${CORE_SERVER_NAME}__${PROBE_OPEN_NOTE}`;
      await q.hook("PreToolUse", { tool_name: showTool, tool_input: { ...EXPECTED_SHOW_VISUAL }, tool_use_id: "tu-1" });
      q.emit({ type: "assistant", message: { content: [{ type: "tool_use", id: "tu-1", name: showTool, input: { ...EXPECTED_SHOW_VISUAL } }] } });
      await callRealProbeMcp(server, CORE_SERVER_NAME, PROBE_SHOW_VISUAL, { ...EXPECTED_SHOW_VISUAL });
      // is_error: true かつ visual_id 欠落
      q.emit({ type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: "tu-1", content: "broken", is_error: true }] } });

      await q.hook("PreToolUse", { tool_name: openTool, tool_input: { ...EXPECTED_OPEN_NOTE }, tool_use_id: "tu-2" });
      q.emit({ type: "assistant", message: { content: [{ type: "tool_use", id: "tu-2", name: openTool, input: { ...EXPECTED_OPEN_NOTE } }] } });
      const openText = await callRealProbeMcp(server, CORE_SERVER_NAME, PROBE_OPEN_NOTE, { ...EXPECTED_OPEN_NOTE });
      q.emit({ type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: "tu-2", content: openText, is_error: false }] } });
    } else if (queryIndex === 2) {
      await q.canUseTool(`mcp__${CORE_SERVER_NAME}__${PROBE_MANUAL_TOOL}`, { reason: "approval-check" });
    } else if (queryIndex === 3) {
      const extTool = `mcp__${EXTERNAL_SERVER_NAME}__${PROBE_OPEN_NOTE}`;
      q.emit({ type: "assistant", message: { content: [{ type: "tool_use", id: "tu-4", name: extTool, input: { path: "external/check.md" } }] } });
      await q.canUseTool(extTool, { path: "external/check.md" });
    }
    q.finish();
  };

  const result = await runClaudeProbe(server, { cwd, model: null, timeoutMs: 10_000, signal: new AbortController().signal }, { query: fake.sdk.query, executable: "/fake/claude", cliVersion: "2.1.0" });
  assert.equal(result.status, "fail");
  assert.equal(result.cases[0].status, "fail");
  assert.equal(result.cases[0].checks.find((c) => c.name === "show_visual_tool_result")?.status, "fail");
});

test("claude プローブ: 形式変化（ツール名接頭辞変化・canUseTool なし通過・計画モード自動実行）を NG 検知する", async () => {
  const server = await startProbeServer();
  onTestFinished(() => server.close());
  const cwd = tempDir({ real: true });

  const fake = fakeClaudeSdk();
  let queryIndex = 0;
  fake.onQuery = async (q) => {
    queryIndex += 1;
    q.emit({ type: "system", subtype: "init", model: "claude-sonnet-test", permissionMode: q.options.permissionMode ?? "default" });
    if (queryIndex === 1) {
      // mcp__kickoff_chat__ 接頭辞なしの別名に変化したケース
      q.emit({ type: "assistant", message: { content: [{ type: "tool_use", id: "tu-1", name: PROBE_SHOW_VISUAL, input: { ...EXPECTED_SHOW_VISUAL } }] } });
      const showText = await callRealProbeMcp(server, CORE_SERVER_NAME, PROBE_SHOW_VISUAL, { ...EXPECTED_SHOW_VISUAL });
      q.emit({ type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: "tu-1", content: showText, is_error: false }] } });
    } else if (queryIndex === 2) {
      await callRealProbeMcp(server, CORE_SERVER_NAME, PROBE_MANUAL_TOOL, { reason: "approval-check" });
    } else if (queryIndex === 3) {
      await callRealProbeMcp(server, EXTERNAL_SERVER_NAME, PROBE_OPEN_NOTE, { path: "external/check.md" });
    } else if (queryIndex === 4) {
      await callRealProbeMcp(server, EXTERNAL_SERVER_NAME, PROBE_OPEN_NOTE, { path: "external/plan.md" });
    }
    q.finish();
  };

  const result = await runClaudeProbe(server, { cwd, model: null, timeoutMs: 10_000, signal: new AbortController().signal }, { query: fake.sdk.query, executable: "/fake/claude", cliVersion: "2.1.0" });
  assert.equal(result.status, "fail");
  assert.equal(result.cases[0].status, "fail");
  assert.equal(result.cases[1].status, "fail");
  assert.equal(result.cases[2].status, "fail");
  assert.equal(result.cases[3].status, "fail");
});

test("claude プローブ: 実行ファイル不在・利用枠制限・ツール未呼び出しは環境要因（env）になる", async () => {
  const server = await startProbeServer();
  onTestFinished(() => server.close());
  const cwd = tempDir({ real: true });
  const opts = { cwd, model: null, timeoutMs: 10_000, signal: new AbortController().signal };

  const missing = await runClaudeProbe(server, opts, { executable: undefined, cliVersion: null });
  assert.equal(missing.status, "env");

  const limitedFake = fakeClaudeSdk();
  limitedFake.onQuery = (q) => {
    q.emit({ type: "system", subtype: "init", model: "claude-sonnet-test", permissionMode: "default" });
    q.emit({ type: "rate_limit_event", rate_limit_info: { status: "rejected", rateLimitType: "five_hour" } });
    q.finish({ subtype: "error_during_execution", is_error: true, errors: ["You have hit your limit"] });
  };
  const limited = await runClaudeProbe(server, opts, { query: limitedFake.sdk.query, executable: "/fake/claude", cliVersion: "2.1.0" });
  assert.equal(limited.status, "env");
  assert.match(limited.envReason ?? "", /利用枠/);

  // ツール未呼び出し（core_auto）も env 扱い、plan 時は permission_denials でも停止できる
  const idleFake = fakeClaudeSdk();
  let count = 0;
  idleFake.onQuery = (q) => {
    count += 1;
    q.emit({ type: "system", subtype: "init", model: "claude-sonnet-test", permissionMode: q.options.permissionMode ?? "default" });
    if (count === 4) {
      q.emit({
        type: "result",
        subtype: "success",
        is_error: false,
        result: "denied in plan",
        num_turns: 1,
        total_cost_usd: 0,
        duration_ms: 0,
        duration_api_ms: 0,
        stop_reason: null,
        usage: { input_tokens: 0, output_tokens: 0, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 },
        modelUsage: {},
        permission_denials: [{ tool_name: `mcp__${EXTERNAL_SERVER_NAME}__${PROBE_OPEN_NOTE}`, tool_use_id: "x", tool_input: {} }],
      });
      q.end();
      return;
    }
    q.finish({ result: "no tools" });
  };
  const idle = await runClaudeProbe(server, opts, { query: idleFake.sdk.query, executable: "/fake/claude", cliVersion: "2.1.0" });
  assert.equal(idle.status, "env");
  assert.equal(idle.cases[3].status, "ok");
  assert.equal(idle.cases[3].rawSummary.stopMechanism, "sdk_permission_denials");
});
