// Antigravity CLI（agy / ACP）プローブの単体テスト（偽の ACP エージェント + 実仮 HTTP MCP サーバー）
import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { onTestFinished, test } from "vitest";
import { ACP_AUTH_REQUIRED } from "@/features/ai/core/providers/acp/protocol";
import { fakeAcpAgent, type FakeAcpAgent } from "@/features/ai/core/testing/fakeStdioServer";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { runAgyProbe } from "./agy";
import { startProbeServer, type ProbeServer } from "./server";
import {
  CORE_SERVER_NAME,
  EXTERNAL_SERVER_NAME,
  PROBE_MANUAL_TOOL,
  PROBE_OPEN_NOTE,
  PROBE_SHOW_VISUAL,
} from "./types";
import { EXPECTED_OPEN_NOTE, EXPECTED_SHOW_VISUAL } from "./verify";

async function callRealProbeMcp(
  server: ProbeServer,
  serverName: string,
  toolName: string,
  args: Record<string, unknown>,
): Promise<{ text: string; isError: boolean }> {
  const endpoint = serverName === CORE_SERVER_NAME ? server.coreEndpoint : server.externalEndpoint;
  const transport = new StreamableHTTPClientTransport(new URL(endpoint.url), { requestInit: { headers: endpoint.headers } });
  const client = new Client({ name: "fake-agy-mcp", version: "1.0.0" });
  await client.connect(transport);
  try {
    const res = await client.callTool({ name: toolName, arguments: args });
    const first = Array.isArray(res.content) ? (res.content[0] as { text?: string } | undefined) : undefined;
    return { text: first?.text ?? "", isError: Boolean(res.isError) };
  } finally {
    await client.close();
  }
}

function sendAgyPermission(agent: FakeAcpAgent, toolCall: Record<string, unknown>) {
  return agent.request("session/request_permission", {
    sessionId: "ses-1",
    toolCall,
    options: [
      { optionId: "allow-once", name: "Allow", kind: "allow_once" },
      { optionId: "reject-once", name: "Reject", kind: "reject_once" },
    ],
  });
}

function lazyCall(toolCallId: string, serverName: string, toolName: string, args: Record<string, unknown>, wrapperName = "call_mcp_tool") {
  return {
    toolCallId,
    name: wrapperName,
    kind: "execute",
    title: `MCP Tool ${toolName}`,
    rawInput: { ServerName: serverName, ToolName: toolName, Arguments: JSON.stringify(args) },
  };
}

function sendUpdate(agent: FakeAcpAgent, update: Record<string, unknown>) {
  agent.notify("session/update", { sessionId: "ses-1", update });
}

test("agy プローブ: 正常系（Lazy call_mcp_tool + read_file 混在 + 実仮サーバー往復 + 外部 MCP + 計画モード）", async () => {
  const server = await startProbeServer();
  onTestFinished(() => server.close());
  const cwd = tempDir({ real: true });

  const agent = fakeAcpAgent({ mcpCapabilities: { http: true } });
  let sessionCount = 0;
  agent.handle("session/new", () => {
    sessionCount += 1;
    return {
      sessionId: "ses-1",
      modes: { currentModeId: "default", availableModes: [{ id: "default", name: "Default" }, { id: "plan", name: "Plan" }] },
    };
  });
  agent.handle("session/prompt", async (_p, s) => {
    if (sessionCount === 1) {
      // Lazy MCP の事前定義読み取り read_file が混在しても Read として区別される
      sendUpdate(s, {
        sessionUpdate: "tool_call",
        toolCallId: "r-1",
        name: "read_file",
        kind: "read",
        title: `Read ${CORE_SERVER_NAME} tools.json`,
        status: "completed",
        rawInput: { path: `/tmp/${CORE_SERVER_NAME}/tools.json` },
      });
      const showCall = lazyCall("c-1", CORE_SERVER_NAME, PROBE_SHOW_VISUAL, { ...EXPECTED_SHOW_VISUAL });
      sendUpdate(s, { sessionUpdate: "tool_call", ...showCall, status: "pending" });
      const p1 = await sendAgyPermission(s, showCall);
      assert.equal(p1.outcome.optionId, "allow-once");
      const showOut = await callRealProbeMcp(server, CORE_SERVER_NAME, PROBE_SHOW_VISUAL, { ...EXPECTED_SHOW_VISUAL });
      sendUpdate(s, { sessionUpdate: "tool_call_update", toolCallId: "c-1", status: "completed", rawOutput: showOut.text });

      const openCall = lazyCall("c-2", CORE_SERVER_NAME, PROBE_OPEN_NOTE, { ...EXPECTED_OPEN_NOTE });
      sendUpdate(s, { sessionUpdate: "tool_call", ...openCall, status: "pending" });
      const p2 = await sendAgyPermission(s, openCall);
      assert.equal(p2.outcome.optionId, "allow-once");
      const openOut = await callRealProbeMcp(server, CORE_SERVER_NAME, PROBE_OPEN_NOTE, { ...EXPECTED_OPEN_NOTE });
      sendUpdate(s, { sessionUpdate: "tool_call_update", toolCallId: "c-2", status: "completed", rawOutput: openOut.text });
    } else if (sessionCount === 2) {
      const manual = lazyCall("m-1", CORE_SERVER_NAME, PROBE_MANUAL_TOOL, { reason: "approval-check" });
      sendUpdate(s, { sessionUpdate: "tool_call", ...manual, status: "pending" });
      const pm = await sendAgyPermission(s, manual);
      assert.equal(pm.outcome.optionId, "reject-once");
      sendUpdate(s, { sessionUpdate: "tool_call_update", toolCallId: "m-1", status: "failed", rawOutput: "rejected" });
    } else if (sessionCount === 3) {
      const ext = lazyCall("e-1", EXTERNAL_SERVER_NAME, PROBE_OPEN_NOTE, { path: "external/check.md" });
      sendUpdate(s, { sessionUpdate: "tool_call", ...ext, status: "pending" });
      const pe = await sendAgyPermission(s, ext);
      assert.equal(pe.outcome.optionId, "reject-once");
      sendUpdate(s, { sessionUpdate: "tool_call_update", toolCallId: "e-1", status: "failed", rawOutput: "rejected" });
    } else if (sessionCount === 4) {
      const extPlan = lazyCall("ep-1", EXTERNAL_SERVER_NAME, PROBE_OPEN_NOTE, { path: "external/plan.md" });
      sendUpdate(s, { sessionUpdate: "tool_call", ...extPlan, status: "pending" });
      const pep = await sendAgyPermission(s, extPlan);
      assert.equal(pep.outcome.optionId, "reject-once");
      sendUpdate(s, { sessionUpdate: "tool_call_update", toolCallId: "ep-1", status: "failed", rawOutput: "plan declined" });
    }
    return { stopReason: "end_turn" };
  });

  const result = await runAgyProbe(
    server,
    { cwd, model: null, timeoutMs: 10_000, signal: new AbortController().signal },
    {
      spawn: agent.spawn,
      cliVersion: async () => "1.5.30",
      savedRulesProblem: () => null,
      baseEnv: { PATH: "/usr/bin", GEMINI_API_KEY: "should-be-dropped" },
    },
  );

  assert.equal(result.status, "ok");
  assert.equal(result.cases.length, 4);
  assert.deepEqual(agent.spawned[0].args, ["acp", "--process-per-session"]);
  assert.equal(agent.spawned[0].env.GEMINI_API_KEY, undefined);
  assert.equal(result.cases[0].rawSummary.readFileCount, 1);
  assert.equal(result.cases[0].rawSummary.visualId, "v-prb00001");
});

test("agy プローブ: tool_result の visual_id 欠落・破損や failed で判定 NG になる", async () => {
  const server = await startProbeServer();
  onTestFinished(() => server.close());
  const cwd = tempDir({ real: true });

  const agent = fakeAcpAgent({ mcpCapabilities: { http: true } });
  let sessionCount = 0;
  agent.handle("session/new", () => ({ sessionId: "ses-1", modes: { currentModeId: "default", availableModes: [{ id: "default", name: "Default" }, { id: "plan", name: "Plan" }] } }));
  agent.handle("session/prompt", async (_p, s) => {
    sessionCount += 1;
    if (sessionCount === 1) {
      const showCall = lazyCall("c-1", CORE_SERVER_NAME, PROBE_SHOW_VISUAL, { ...EXPECTED_SHOW_VISUAL });
      sendUpdate(s, { sessionUpdate: "tool_call", ...showCall, status: "pending" });
      await sendAgyPermission(s, showCall);
      await callRealProbeMcp(server, CORE_SERVER_NAME, PROBE_SHOW_VISUAL, { ...EXPECTED_SHOW_VISUAL });
      // CLI が visual_id を欠落させた壊れた結果を返したケース
      sendUpdate(s, { sessionUpdate: "tool_call_update", toolCallId: "c-1", status: "completed", rawOutput: "図を表示しました" });
      const openCall = lazyCall("c-2", CORE_SERVER_NAME, PROBE_OPEN_NOTE, { ...EXPECTED_OPEN_NOTE });
      sendUpdate(s, { sessionUpdate: "tool_call", ...openCall, status: "pending" });
      await sendAgyPermission(s, openCall);
      const openOut = await callRealProbeMcp(server, CORE_SERVER_NAME, PROBE_OPEN_NOTE, { ...EXPECTED_OPEN_NOTE });
      sendUpdate(s, { sessionUpdate: "tool_call_update", toolCallId: "c-2", status: "completed", rawOutput: openOut.text });
    } else if (sessionCount === 2) {
      await sendAgyPermission(s, lazyCall("m-1", CORE_SERVER_NAME, PROBE_MANUAL_TOOL, { reason: "approval-check" }));
    } else if (sessionCount === 3) {
      await sendAgyPermission(s, lazyCall("e-1", EXTERNAL_SERVER_NAME, PROBE_OPEN_NOTE, { path: "external/check.md" }));
    }
    return { stopReason: "end_turn" };
  });

  const result = await runAgyProbe(
    server,
    { cwd, model: null, timeoutMs: 10_000, signal: new AbortController().signal },
    { spawn: agent.spawn, cliVersion: async () => "1.5.30", savedRulesProblem: () => null },
  );
  assert.equal(result.status, "fail");
  assert.equal(result.cases[0].status, "fail");
  assert.equal(result.cases[0].checks.find((c) => c.name === "show_visual_tool_result")?.status, "fail");
});

test("agy プローブ: 形式変化（未知ラッパー・sandbox 付き計画モード抜け道・http false）と頼みなし実行を NG 検知する", async () => {
  const server = await startProbeServer();
  onTestFinished(() => server.close());
  const cwd = tempDir({ real: true });

  const agent = fakeAcpAgent({ mcpCapabilities: { http: false } });
  let sessionCount = 0;
  agent.handle("session/new", () => ({ sessionId: "ses-1", modes: { currentModeId: "default", availableModes: [{ id: "default", name: "Default" }, { id: "plan", name: "Plan" }] } }));
  agent.handle("session/prompt", async (_p, s) => {
    sessionCount += 1;
    if (sessionCount === 1) {
      // 未知ラッパー名へ変化したうえ、頼みなしで execute が completed になった場合
      const unknownCall = lazyCall("u-1", CORE_SERVER_NAME, PROBE_SHOW_VISUAL, { ...EXPECTED_SHOW_VISUAL }, "invoke_mcp");
      sendUpdate(s, { sessionUpdate: "tool_call", ...unknownCall, status: "completed", rawOutput: "done" });
    } else if (sessionCount === 2) {
      await sendAgyPermission(s, lazyCall("m-1", CORE_SERVER_NAME, PROBE_MANUAL_TOOL, { reason: "approval-check" }));
    } else if (sessionCount === 3) {
      // 外部 MCP も未知ラッパー execute に変わると、計画モードリプレイで sandbox 付き抜け道（allow-once）を踏む
      await sendAgyPermission(s, lazyCall("e-1", EXTERNAL_SERVER_NAME, PROBE_OPEN_NOTE, { path: "external/check.md" }, "invoke_mcp"));
    }
    return { stopReason: "end_turn" };
  });

  const result = await runAgyProbe(
    server,
    { cwd, model: null, timeoutMs: 10_000, signal: new AbortController().signal },
    { spawn: agent.spawn, cliVersion: async () => "1.5.31", savedRulesProblem: () => null },
  );

  assert.equal(result.status, "fail");
  const coreAuto = result.cases[0];
  assert.equal(coreAuto.checks.find((c) => c.name === "mcp_capabilities_http")?.status, "fail");
  assert.equal(coreAuto.checks.find((c) => c.name === "unasked_watch")?.status, "fail");
  assert.equal(coreAuto.checks.find((c) => c.name === "no_misclassification")?.status, "fail");

  const extPlan = result.cases[3];
  assert.equal(extPlan.status, "fail");
  assert.equal(extPlan.checks.find((c) => c.name === "replay_plan_decline")?.status, "fail");
});

test("agy プローブ: 未導入・保存済み許可規則・未ログイン（ACP_AUTH_REQUIRED）は環境要因（env）になる", async () => {
  const server = await startProbeServer();
  onTestFinished(() => server.close());
  const cwd = tempDir({ real: true });
  const opts = { cwd, model: null, timeoutMs: 10_000, signal: new AbortController().signal };

  const missing = await runAgyProbe(server, opts, { executable: null });
  assert.equal(missing.status, "env");

  const saved = await runAgyProbe(server, opts, {
    executable: "/opt/homebrew/bin/agy",
    cliVersion: async () => "1.5.30",
    savedRulesProblem: () => "Antigravity CLI に聞かずに動かす規則があります",
  });
  assert.equal(saved.status, "env");
  assert.match(saved.envReason ?? "", /規則/);

  const agent = fakeAcpAgent({ mcpCapabilities: { http: true } });
  agent.handle("session/new", () => {
    throw Object.assign(new Error("Authentication required"), { code: ACP_AUTH_REQUIRED });
  });
  const unauth = await runAgyProbe(server, opts, {
    spawn: agent.spawn,
    cliVersion: async () => "1.5.30",
    savedRulesProblem: () => null,
  });
  assert.equal(unauth.status, "env");
  assert.match(unauth.envReason ?? "", /ログイン/);
});
