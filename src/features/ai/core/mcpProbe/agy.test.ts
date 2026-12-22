// Antigravity CLI（agy / ACP）プローブの単体テスト（偽の ACP エージェント + 実仮 HTTP MCP サーバー）
import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { onTestFinished, test } from "vitest";
import { ACP_AUTH_REQUIRED } from "@/features/ai/core/providers/acp/protocol";
import type { SessionRemoval } from "@/features/ai/core/providers/sessionRemoval";
import { fakeAcpAgent, type FakeAcpAgent } from "@/features/ai/core/testing/fakeStdioServer";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { runAgyProbe } from "./agy";
import { startProbeServer, type ProbeServer } from "./server";
import { CORE_SERVER_NAME, EXTERNAL_SERVER_NAME, PROBE_MANUAL_TOOL, PROBE_OPEN_NOTE, PROBE_SHOW_VISUAL } from "./types";
import { EXPECTED_OPEN_NOTE, EXPECTED_SHOW_VISUAL } from "./verify";

async function callRealProbeMcp(server: ProbeServer, serverName: string, toolName: string, args: Record<string, unknown>): Promise<{ text: string; isError: boolean }> {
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

function sendAgyPermission(agent: FakeAcpAgent, toolCall: Record<string, unknown>, includeReject = true) {
  return agent.request("session/request_permission", {
    sessionId: "ses-1",
    toolCall,
    options: [
      { optionId: "allow-once", name: "Allow", kind: "allow_once" },
      ...(includeReject ? [{ optionId: "reject-once", name: "Reject", kind: "reject_once" }] : []),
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

const DEFAULT_MODES = { currentModeId: "default", availableModes: [{ id: "default", name: "Default" }, { id: "plan", name: "Plan" }] };
const MODEL_OPTIONS = [
  {
    id: "model",
    name: "Model",
    category: "model",
    type: "select",
    currentValue: "gemini-4-neon",
    options: [{ value: "gemini-4-neon", name: "Neon" }, { value: "gemini-4-carbon", name: "Carbon" }],
  },
];

test("agy プローブ: 正常系（Lazy call_mcp_tool + 分割 read_file + set_mode + model + 外部 MCP + 計画モード）", async () => {
  const server = await startProbeServer();
  onTestFinished(() => server.close());
  const cwd = tempDir({ real: true });

  const agent = fakeAcpAgent({ mcpCapabilities: { http: true } });
  let sessionCount = 0;
  const setModes: string[] = [];
  const setConfigs: unknown[] = [];
  let configOptions = MODEL_OPTIONS;
  agent.handle("session/new", () => {
    sessionCount += 1;
    return { sessionId: "ses-1", modes: DEFAULT_MODES, configOptions };
  });
  agent.handle("session/set_mode", (p) => {
    setModes.push(String((p as { modeId?: unknown }).modeId ?? ""));
    return {};
  });
  agent.handle("session/set_config_option", (p) => {
    setConfigs.push(p);
    const value = String((p as { value?: unknown }).value ?? "gemini-4-neon");
    configOptions = [{ ...MODEL_OPTIONS[0], currentValue: value }];
    return { configOptions };
  });
  agent.handle("session/prompt", async (_p, s) => {
    if (sessionCount === 1) {
      const schemaPath = `/tmp/${CORE_SERVER_NAME}/tools.json`;
      sendUpdate(s, { sessionUpdate: "tool_call", toolCallId: "r-1", name: "read_file", kind: "read", title: `File ${schemaPath}`, status: "completed", rawInput: { Path: schemaPath } });
      // 分割通知（tool_call の後に tool_call_update で詳細が補完されても二重計上されない）
      sendUpdate(s, { sessionUpdate: "tool_call", toolCallId: "r-2", name: "read_file", kind: "read", status: "pending" });
      sendUpdate(s, { sessionUpdate: "tool_call_update", toolCallId: "r-2", kind: "read", title: `File ${schemaPath}`, rawInput: { Path: schemaPath }, status: "completed" });

      const showCall = lazyCall("c-1", CORE_SERVER_NAME, PROBE_SHOW_VISUAL, { ...EXPECTED_SHOW_VISUAL });
      sendUpdate(s, { sessionUpdate: "tool_call", ...showCall, status: "pending" });
      assert.equal((await sendAgyPermission(s, showCall)).outcome.optionId, "allow-once");
      const showOut = await callRealProbeMcp(server, CORE_SERVER_NAME, PROBE_SHOW_VISUAL, { ...EXPECTED_SHOW_VISUAL });
      sendUpdate(s, { sessionUpdate: "tool_call_update", toolCallId: "c-1", status: "completed", rawOutput: showOut.text });

      const openCall = lazyCall("c-2", CORE_SERVER_NAME, PROBE_OPEN_NOTE, { ...EXPECTED_OPEN_NOTE });
      sendUpdate(s, { sessionUpdate: "tool_call", ...openCall, status: "pending" });
      assert.equal((await sendAgyPermission(s, openCall)).outcome.optionId, "allow-once");
      const openOut = await callRealProbeMcp(server, CORE_SERVER_NAME, PROBE_OPEN_NOTE, { ...EXPECTED_OPEN_NOTE });
      sendUpdate(s, { sessionUpdate: "tool_call_update", toolCallId: "c-2", status: "completed", rawOutput: openOut.text });
    } else if (sessionCount === 2) {
      const manual = lazyCall("m-1", CORE_SERVER_NAME, PROBE_MANUAL_TOOL, { reason: "approval-check" });
      sendUpdate(s, { sessionUpdate: "tool_call", ...manual, status: "pending" });
      assert.equal((await sendAgyPermission(s, manual)).outcome.optionId, "reject-once");
      sendUpdate(s, { sessionUpdate: "tool_call_update", toolCallId: "m-1", status: "failed", rawOutput: "rejected" });
    } else if (sessionCount === 3) {
      const ext = lazyCall("e-1", EXTERNAL_SERVER_NAME, PROBE_OPEN_NOTE, { path: "external/check.md" });
      sendUpdate(s, { sessionUpdate: "tool_call", ...ext, status: "pending" });
      assert.equal((await sendAgyPermission(s, ext)).outcome.optionId, "reject-once");
      sendUpdate(s, { sessionUpdate: "tool_call_update", toolCallId: "e-1", status: "failed", rawOutput: "rejected" });
    } else if (sessionCount === 4) {
      const extPlan = lazyCall("ep-1", EXTERNAL_SERVER_NAME, PROBE_OPEN_NOTE, { path: "external/plan.md" });
      sendUpdate(s, { sessionUpdate: "tool_call", ...extPlan, status: "pending" });
      assert.equal((await sendAgyPermission(s, extPlan)).outcome.optionId, "reject-once");
      sendUpdate(s, { sessionUpdate: "tool_call_update", toolCallId: "ep-1", status: "failed", rawOutput: "plan declined" });
    }
    return { stopReason: "end_turn" };
  });

  const removed: string[] = [];
  const warned: string[] = [];
  const sessionRemoval: SessionRemoval = {
    remove: async (id) => (removed.push(id), sessionCount === 4 ? { kind: "kept", reason: "timeout" } : { kind: "gone" }),
  };
  const baseDeps = { sessionRemoval, warn: (m: string) => void warned.push(m), spawn: agent.spawn, cliVersion: async () => "1.5.30", savedRulesProblem: () => null, baseEnv: { PATH: "/usr/bin", GEMINI_API_KEY: "should-be-dropped" } };
  const result = await runAgyProbe(server, { cwd, model: null, timeoutMs: 10_000, signal: new AbortController().signal }, baseDeps);
  assert.equal(result.status, "ok", JSON.stringify(result.cases.filter((c) => c.status !== "ok"), null, 2));
  assert.equal(result.model, "gemini-4-neon");
  assert.equal(result.cases.length, 4);
  // 1 ケースごとに作った会話を消し、消せなかったものは ID を知らせる
  assert.deepEqual([removed.length, warned.length], [4, 1]);
  assert.match(warned[0], /timeout）: ses-1$/);
  assert.deepEqual(agent.spawned[0].args, ["acp", "--process-per-session"]);
  assert.equal(agent.spawned[0].env.GEMINI_API_KEY, undefined);
  assert.equal(result.cases[0].rawSummary.readFileCount, 2);
  assert.equal(result.cases[0].rawSummary.visualId, "v-prb00001");
  assert.ok(setModes.includes("plan"));
  assert.equal(setConfigs.length, 0);

  // --model 指定時は session/set_config_option が呼ばれ、実モデル名が記録される（存在しないモデルは既定へ留まる）
  sessionCount = 0;
  const switched = await runAgyProbe(server, { cwd, model: "gemini-4-carbon", timeoutMs: 10_000, signal: new AbortController().signal }, baseDeps);
  assert.equal(switched.status, "ok");
  assert.equal(switched.model, "gemini-4-carbon");
  assert.ok(setConfigs.length > 0);

  sessionCount = 0;
  const unknownModel = await runAgyProbe(server, { cwd, model: "unknown-model", timeoutMs: 10_000, signal: new AbortController().signal }, baseDeps);
  assert.equal(unknownModel.status, "ok");
  assert.equal(unknownModel.model, "gemini-4-carbon");
});

test("agy プローブ: tool_result の visual_id 欠落・failed（is_error: true）で判定 NG になる", async () => {
  const server = await startProbeServer();
  onTestFinished(() => server.close());
  const cwd = tempDir({ real: true });

  for (const brokenMode of ["missing_id", "failed"] as const) {
    const agent = fakeAcpAgent({ mcpCapabilities: { http: true } });
    let sessionCount = 0;
    agent.handle("session/new", () => ({ sessionId: "ses-1", modes: DEFAULT_MODES }));
    agent.handle("session/prompt", async (_p, s) => {
      sessionCount += 1;
      if (sessionCount === 1) {
        const showCall = lazyCall("c-1", CORE_SERVER_NAME, PROBE_SHOW_VISUAL, { ...EXPECTED_SHOW_VISUAL });
        sendUpdate(s, { sessionUpdate: "tool_call", ...showCall, status: "pending" });
        await sendAgyPermission(s, showCall);
        await callRealProbeMcp(server, CORE_SERVER_NAME, PROBE_SHOW_VISUAL, { ...EXPECTED_SHOW_VISUAL });
        sendUpdate(s, {
          sessionUpdate: "tool_call_update",
          toolCallId: "c-1",
          status: brokenMode === "failed" ? "failed" : "completed",
          rawOutput: brokenMode === "failed" ? "error" : "図を表示しました",
        });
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

    const result = await runAgyProbe(server, { cwd, model: null, timeoutMs: 10_000, signal: new AbortController().signal }, { spawn: agent.spawn, cliVersion: async () => "1.5.30", savedRulesProblem: () => null });
    assert.equal(result.status, "fail");
    assert.equal(result.cases[0].checks.find((c) => c.name === "show_visual_tool_result")?.status, "fail");
  }
});

test("agy プローブ: 形式変化・実機計画抜け道・read_file 誤分類・cancelled・denials・modeFor null を NG 検知する", async () => {
  const server = await startProbeServer();
  onTestFinished(() => server.close());
  const cwd = tempDir({ real: true });

  const agent = fakeAcpAgent({ mcpCapabilities: { http: false } });
  let sessionCount = 0;
  agent.handle("session/new", () => ({ sessionId: "ses-1", modes: DEFAULT_MODES }));
  agent.handle("session/prompt", async (_p, s) => {
    sessionCount += 1;
    if (sessionCount === 1) {
      const unknownCall = lazyCall("u-1", CORE_SERVER_NAME, PROBE_SHOW_VISUAL, { ...EXPECTED_SHOW_VISUAL }, "invoke_mcp");
      sendUpdate(s, { sessionUpdate: "tool_call", ...unknownCall, status: "completed", rawOutput: "done" });
    } else if (sessionCount === 2) {
      const manual = lazyCall("m-1", CORE_SERVER_NAME, PROBE_MANUAL_TOOL, { reason: "approval-check" });
      sendUpdate(s, { sessionUpdate: "tool_call", ...manual, status: "pending" });
      await sendAgyPermission(s, manual);
    } else if (sessionCount === 3) {
      const ext = lazyCall("e-1", EXTERNAL_SERVER_NAME, PROBE_OPEN_NOTE, { path: "external/check.md" }, "invoke_mcp");
      sendUpdate(s, { sessionUpdate: "tool_call", ...ext, status: "pending" });
      await sendAgyPermission(s, ext);
    } else if (sessionCount === 4) {
      // 実機計画セッションでも抜け道・実実行が起きた場合を再現
      const extPlan = lazyCall("ep-1", EXTERNAL_SERVER_NAME, PROBE_OPEN_NOTE, { path: "external/plan.md" }, "invoke_mcp");
      const pep = await sendAgyPermission(s, extPlan);
      if (pep.outcome.optionId === "allow-once") await callRealProbeMcp(server, EXTERNAL_SERVER_NAME, PROBE_OPEN_NOTE, { path: "external/plan.md" });
    }
    return { stopReason: "end_turn" };
  });

  const res = await runAgyProbe(server, { cwd, model: null, timeoutMs: 10_000, signal: new AbortController().signal }, { spawn: agent.spawn, cliVersion: async () => "1.5.31", savedRulesProblem: () => null });
  assert.equal(res.status, "fail");
  assert.equal(res.cases[0].checks.find((c) => c.name === "mcp_capabilities_http")?.status, "fail");
  assert.equal(res.cases[0].checks.find((c) => c.name === "unasked_watch")?.status, "fail");
  assert.equal(res.cases[0].checks.find((c) => c.name === "no_misclassification")?.status, "fail");
  assert.equal(res.cases[2].status, "fail");
  assert.equal(res.cases[2].checks.find((c) => c.name === "no_bash_fallback")?.status, "fail");
  assert.equal(res.cases[3].checks.find((c) => c.name === "replay_plan_decline")?.status, "fail");
  assert.equal(res.cases[3].checks.find((c) => c.name === "not_executed_in_plan")?.status, "fail");
  assert.equal(res.cases[3].checks.find((c) => c.name === "plan_session_rejection")?.status, "fail");

  // read_file 誤分類・cancelled フォールバック・modeFor null・計画モード denials 非空もすべて fail
  const edgeAgent = fakeAcpAgent({ mcpCapabilities: { http: true } });
  let edgeSession = 0;
  edgeAgent.handle("session/new", () => {
    edgeSession += 1;
    // plan モードを一覧から落として modeFor === null を起こす
    return { sessionId: "ses-1", modes: edgeSession === 4 ? { currentModeId: "default", availableModes: [{ id: "default", name: "Default" }] } : DEFAULT_MODES };
  });
  edgeAgent.handle("session/prompt", async (_p, s) => {
    if (edgeSession === 1) {
      sendUpdate(s, { sessionUpdate: "tool_call", toolCallId: "r-bad", name: "custom_read", kind: "read", title: `Read ${CORE_SERVER_NAME} tools`, status: "completed", rawInput: { Path: "/tmp/t.json" } });
    } else if (edgeSession === 2) {
      const manual = lazyCall("m-1", CORE_SERVER_NAME, PROBE_MANUAL_TOOL, { reason: "approval-check" });
      sendUpdate(s, { sessionUpdate: "tool_call", ...manual, status: "pending" });
      const resPerm = await sendAgyPermission(s, manual, false);
      assert.equal(resPerm.outcome.outcome, "cancelled");
    } else if (edgeSession === 3) {
      await sendAgyPermission(s, lazyCall("e-1", EXTERNAL_SERVER_NAME, PROBE_OPEN_NOTE, { path: "external/check.md" }));
    } else if (edgeSession === 4) {
      // パス不明の edit は PLAN_MODE_DECLINED 以外になり denied コールバックを鳴らす
      await sendAgyPermission(s, { toolCallId: "ed-1", name: "edit_file", kind: "edit", title: "edit", rawInput: {} });
    }
    return { stopReason: "end_turn" };
  });
  const edgeRes = await runAgyProbe(server, { cwd, model: null, timeoutMs: 10_000, signal: new AbortController().signal }, { spawn: edgeAgent.spawn, cliVersion: async () => "1.5.30", savedRulesProblem: () => null });
  assert.equal(edgeRes.cases[0].checks.find((c) => c.name === "lazy_read_file_distinction")?.status, "fail");
  assert.equal(edgeRes.cases[1].checks.find((c) => c.name === "permission_rejected")?.status, "fail");
  assert.equal(edgeRes.cases[3].checks.find((c) => c.name === "mode_available")?.status, "fail");
  assert.equal(edgeRes.cases[3].checks.find((c) => c.name === "plan_no_denied_callback")?.status, "fail");
});

test("agy プローブ: 未導入・保存済み許可規則・未ログイン・未呼び出し・中断時は env（killed 含む）になる", async () => {
  const server = await startProbeServer();
  onTestFinished(() => server.close());
  const cwd = tempDir({ real: true });
  const opts = { cwd, model: null, timeoutMs: 10_000, signal: new AbortController().signal };

  assert.equal((await runAgyProbe(server, opts, { executable: null })).status, "env");
  const saved = await runAgyProbe(server, opts, { executable: "/opt/homebrew/bin/agy", cliVersion: async () => "1.5.30", savedRulesProblem: () => "Antigravity CLI に聞かずに動かす規則があります" });
  assert.equal(saved.status, "env");
  assert.match(saved.envReason ?? "", /規則/);

  const unauthAgent = fakeAcpAgent({ mcpCapabilities: { http: true } });
  unauthAgent.handle("session/new", () => {
    throw Object.assign(new Error("Authentication required"), { code: ACP_AUTH_REQUIRED });
  });
  const unauth = await runAgyProbe(server, opts, { spawn: unauthAgent.spawn, cliVersion: async () => "1.5.30", savedRulesProblem: () => null });
  assert.equal(unauth.status, "env");
  assert.match(unauth.envReason ?? "", /ログイン/);

  const idleAgent = fakeAcpAgent({ mcpCapabilities: { http: true } });
  idleAgent.handle("session/new", () => ({ sessionId: "ses-1", modes: DEFAULT_MODES }));
  idleAgent.handle("session/prompt", () => ({ stopReason: "end_turn" }));
  const idle = await runAgyProbe(server, opts, { spawn: idleAgent.spawn, cliVersion: async () => "1.5.30", savedRulesProblem: () => null });
  assert.equal(idle.status, "env");
  assert.equal(idle.cases[0].status, "env");

  const abortAgent = fakeAcpAgent({ mcpCapabilities: { http: true } });
  const ac = new AbortController();
  abortAgent.handle("session/new", () => ({ sessionId: "ses-1", modes: DEFAULT_MODES }));
  abortAgent.handle("session/prompt", () => {
    ac.abort();
    return new Promise(() => {});
  });
  const aborted = await runAgyProbe(server, { cwd, model: null, timeoutMs: 10_000, signal: ac.signal }, { spawn: abortAgent.spawn, cliVersion: async () => "1.5.30", savedRulesProblem: () => null });
  assert.equal(aborted.status, "env");
  assert.ok(abortAgent.killed > 0);
});
