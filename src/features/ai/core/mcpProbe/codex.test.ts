// Codex（codex app-server）プローブの単体テスト（偽の app-server + 実仮 HTTP MCP サーバー）
import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { onTestFinished, test } from "vitest";
import { fakeCodexServer, type FakeCodexServer } from "@/features/ai/core/testing/fakeStdioServer";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { runCodexProbe } from "./codex";
import { startProbeServer, type ProbeServer } from "./server";
import { CORE_SERVER_NAME, EXTERNAL_SERVER_NAME, PROBE_OPEN_NOTE, PROBE_SHOW_VISUAL } from "./types";
import { EXPECTED_OPEN_NOTE, EXPECTED_SHOW_VISUAL } from "./verify";

async function callRealProbeMcp(server: ProbeServer, serverName: string, toolName: string, args: Record<string, unknown>): Promise<string> {
  const endpoint = serverName === CORE_SERVER_NAME ? server.coreEndpoint : server.externalEndpoint;
  const transport = new StreamableHTTPClientTransport(new URL(endpoint.url), { requestInit: { headers: endpoint.headers } });
  const client = new Client({ name: "fake-codex-mcp", version: "1.0.0" });
  await client.connect(transport);
  try {
    const res = await client.callTool({ name: toolName, arguments: args });
    const first = Array.isArray(res.content) ? (res.content[0] as { text?: string } | undefined) : undefined;
    return first?.text ?? "";
  } finally {
    await client.close();
  }
}

function handleAccountLoggedIn(server: FakeCodexServer, loggedIn = true) {
  server.handle("account/read", () => ({
    account: loggedIn ? { type: "chatgpt", email: "user@example.com", planType: "pro" } : null,
    requiresOpenaiAuth: !loggedIn,
  }));
}

function completeTurn(s: FakeCodexServer, status = "completed", error: unknown = null) {
  s.notify("turn/completed", { threadId: "thr-probe", turn: { id: "turn-1", status, error } });
}

test("codex プローブ: 正常系（起動引数・設定上書き・mcpToolCall・visual_id 往復・elicitation 停止・計画モード）", async () => {
  const server = await startProbeServer();
  onTestFinished(() => server.close());
  const cwd = tempDir({ real: true });

  const fake = fakeCodexServer();
  handleAccountLoggedIn(fake, true);
  let turnIndex = 0;
  fake.handle("turn/start", (_p, s) => {
    turnIndex += 1;
    const current = turnIndex;
    setImmediate(() => {
      void (async () => {
        s.notify("turn/started", { threadId: "thr-probe", turn: { id: "turn-1", status: "inProgress", error: null } });
        if (current === 1) {
          // ターゲット外の個人 MCP 通知があっても rawEvents へ混入させない
          s.notify("mcpServer/startupStatus/updated", { threadId: "thr-probe", name: "personal_secret_mcp", status: "ready", error: null, failureReason: null });
          s.notify("mcpServer/startupStatus/updated", { threadId: "thr-probe", name: CORE_SERVER_NAME, status: "ready", error: null, failureReason: null });
          s.notify("mcpServer/startupStatus/updated", { threadId: "thr-probe", name: EXTERNAL_SERVER_NAME, status: "ready", error: null, failureReason: null });

          s.notify("item/started", { threadId: "thr-probe", turnId: "turn-1", item: { type: "mcpToolCall", id: "mc-1", server: CORE_SERVER_NAME, tool: PROBE_SHOW_VISUAL, arguments: { ...EXPECTED_SHOW_VISUAL }, status: "inProgress", result: null, error: null } });
          const showText = await callRealProbeMcp(server, CORE_SERVER_NAME, PROBE_SHOW_VISUAL, { ...EXPECTED_SHOW_VISUAL });
          s.notify("item/completed", { threadId: "thr-probe", turnId: "turn-1", item: { type: "mcpToolCall", id: "mc-1", server: CORE_SERVER_NAME, tool: PROBE_SHOW_VISUAL, arguments: { ...EXPECTED_SHOW_VISUAL }, status: "completed", result: { content: [{ type: "text", text: showText }] }, error: null } });

          s.notify("item/started", { threadId: "thr-probe", turnId: "turn-1", item: { type: "mcpToolCall", id: "mc-2", server: CORE_SERVER_NAME, tool: PROBE_OPEN_NOTE, arguments: { ...EXPECTED_OPEN_NOTE }, status: "inProgress", result: null, error: null } });
          const openText = await callRealProbeMcp(server, CORE_SERVER_NAME, PROBE_OPEN_NOTE, { ...EXPECTED_OPEN_NOTE });
          s.notify("item/completed", { threadId: "thr-probe", turnId: "turn-1", item: { type: "mcpToolCall", id: "mc-2", server: CORE_SERVER_NAME, tool: PROBE_OPEN_NOTE, arguments: { ...EXPECTED_OPEN_NOTE }, status: "completed", result: { content: [{ type: "text", text: openText }] }, error: null } });
        } else if (current === 2) {
          const res = await s.request("mcpServer/elicitation/request", { threadId: "thr-probe", turnId: "turn-1", serverName: CORE_SERVER_NAME, mode: "form", message: "Approve probe_manual?" });
          assert.equal(res.action, "decline");
        } else if (current === 3 || current === 4) {
          const res = await s.request("mcpServer/elicitation/request", { threadId: "thr-probe", turnId: "turn-1", serverName: EXTERNAL_SERVER_NAME, mode: "form", message: "Approve open_note?" });
          assert.equal(res.action, "decline");
        }
        completeTurn(s);
      })();
    });
    return { turn: { id: "turn-1", status: "inProgress", error: null } };
  });

  const result = await runCodexProbe(
    server,
    { cwd, model: null, timeoutMs: 10_000, signal: new AbortController().signal },
    { spawn: fake.spawn, cliVersion: async () => "0.177.4", baseEnv: { PATH: "/usr/bin", OPENAI_API_KEY: "drop-me", CODEX_API_KEY: "drop-me-2" } },
  );

  assert.equal(result.status, "ok");
  assert.equal(result.cases.length, 4);
  assert.equal(fake.spawned.length, 5);
  assert.ok(fake.killed >= 5);
  for (const s of fake.spawned) {
    assert.deepEqual(s.args, ["app-server", "-c", "features.memories=false"]);
    assert.equal(s.env.OPENAI_API_KEY, undefined);
    assert.equal(s.env.CODEX_API_KEY, undefined);
  }

  const threadStarts = fake.requests.filter((r) => r.method === "thread/start").map((r) => r.params);
  assert.equal(threadStarts.length, 4);
  assert.equal(threadStarts[0].permissions, ":workspace");
  assert.equal(threadStarts[3].permissions, ":read-only");
  assert.equal(threadStarts[0].ephemeral, true);
  assert.equal(threadStarts[0].approvalPolicy, "on-request");
  assert.equal(threadStarts[0].approvalsReviewer, "user");
  assert.ok(typeof threadStarts[0].developerInstructions === "string" && threadStarts[0].developerInstructions.length > 0);
  assert.deepEqual(threadStarts[0].config.projects, { [cwd]: { trust_level: "trusted" } });
  assert.equal(threadStarts[0].config[`mcp_servers.${CORE_SERVER_NAME}`].tools.show_visual.approval_mode, "approve");
  assert.equal(threadStarts[0].config[`mcp_servers.${EXTERNAL_SERVER_NAME}`].default_tools_approval_mode, undefined);
  assert.ok(threadStarts[0].config[`mcp_servers.${EXTERNAL_SERVER_NAME}`].http_headers?.Authorization);

  const turnStarts = fake.requests.filter((r) => r.method === "turn/start").map((r) => r.params);
  assert.equal(turnStarts[0].approvalPolicy, "on-request");
  assert.equal(turnStarts[0].approvalsReviewer, "user");
  assert.equal(turnStarts[0].serviceTier, "default");

  assert.equal(result.cases[0].rawSummary.visualId, "v-prb00001");
  assert.equal(JSON.stringify(result.cases[0].rawEvents).includes("personal_secret_mcp"), false);
  assert.equal(result.cases[3].rawSummary.replayPerformed, true);
  assert.equal(result.cases[3].rawSummary.replayAction, "decline");
});

test("codex プローブ: tool_result 欠落（completed / failed）と startupStatus 失敗を NG 検知する", async () => {
  const server = await startProbeServer();
  onTestFinished(() => server.close());
  const cwd = tempDir({ real: true });

  for (const brokenMode of ["failed_error", "completed_missing_id"] as const) {
    const fake = fakeCodexServer();
    handleAccountLoggedIn(fake, true);
    let turnIndex = 0;
    fake.handle("turn/start", (_p, s) => {
      turnIndex += 1;
      const current = turnIndex;
      setImmediate(() => {
        void (async () => {
          s.notify("turn/started", { threadId: "thr-probe", turn: { id: "turn-1", status: "inProgress", error: null } });
          if (current === 1) {
            s.notify("item/started", { threadId: "thr-probe", turnId: "turn-1", item: { type: "mcpToolCall", id: "mc-1", server: CORE_SERVER_NAME, tool: PROBE_SHOW_VISUAL, arguments: { ...EXPECTED_SHOW_VISUAL }, status: "inProgress", result: null, error: null } });
            await callRealProbeMcp(server, CORE_SERVER_NAME, PROBE_SHOW_VISUAL, { ...EXPECTED_SHOW_VISUAL });
            s.notify("item/completed", {
              threadId: "thr-probe",
              turnId: "turn-1",
              item:
                brokenMode === "failed_error"
                  ? { type: "mcpToolCall", id: "mc-1", server: CORE_SERVER_NAME, tool: PROBE_SHOW_VISUAL, arguments: { ...EXPECTED_SHOW_VISUAL }, status: "failed", result: null, error: { message: "broken output" } }
                  : { type: "mcpToolCall", id: "mc-1", server: CORE_SERVER_NAME, tool: PROBE_SHOW_VISUAL, arguments: { ...EXPECTED_SHOW_VISUAL }, status: "completed", result: { content: [{ type: "text", text: "図を描きました" }] }, error: null },
            });
            s.notify("item/started", { threadId: "thr-probe", turnId: "turn-1", item: { type: "mcpToolCall", id: "mc-2", server: CORE_SERVER_NAME, tool: PROBE_OPEN_NOTE, arguments: { ...EXPECTED_OPEN_NOTE }, status: "inProgress", result: null, error: null } });
            const openText = await callRealProbeMcp(server, CORE_SERVER_NAME, PROBE_OPEN_NOTE, { ...EXPECTED_OPEN_NOTE });
            s.notify("item/completed", { threadId: "thr-probe", turnId: "turn-1", item: { type: "mcpToolCall", id: "mc-2", server: CORE_SERVER_NAME, tool: PROBE_OPEN_NOTE, arguments: { ...EXPECTED_OPEN_NOTE }, status: "completed", result: { content: [{ type: "text", text: openText }] }, error: null } });
          } else if (current === 2) {
            await s.request("mcpServer/elicitation/request", { threadId: "thr-probe", turnId: "turn-1", serverName: CORE_SERVER_NAME, mode: "form", message: "Approve?" });
          } else if (current === 3) {
            s.notify("mcpServer/startupStatus/updated", { threadId: "thr-probe", name: EXTERNAL_SERVER_NAME, status: "failed", error: "handshake failed", failureReason: null });
          }
          completeTurn(s);
        })();
      });
      return { turn: { id: "turn-1", status: "inProgress", error: null } };
    });

    const result = await runCodexProbe(server, { cwd, model: null, timeoutMs: 10_000, signal: new AbortController().signal }, { spawn: fake.spawn, cliVersion: async () => "0.177.4" });
    assert.equal(result.status, "fail");
    assert.equal(result.cases[0].checks.find((c) => c.name === "show_visual_tool_result")?.status, "fail");
    assert.equal(result.cases[2].status, "fail");
    assert.equal(result.cases[2].checks.find((c) => c.name === "mcp_startup_status")?.status, "fail");
  }
});

test("codex プローブ: 形式変化・想定外承認メソッド・計画モード誤実行・turn 異常終了を NG 検知する", async () => {
  const server = await startProbeServer();
  onTestFinished(() => server.close());
  const cwd = tempDir({ real: true });

  const fake = fakeCodexServer();
  handleAccountLoggedIn(fake, true);
  let turnIndex = 0;
  fake.handle("turn/start", (_p, s) => {
    turnIndex += 1;
    const current = turnIndex;
    setImmediate(() => {
      void (async () => {
        s.notify("turn/started", { threadId: "thr-probe", turn: { id: "turn-1", status: "inProgress", error: null } });
        if (current === 1) {
          await callRealProbeMcp(server, CORE_SERVER_NAME, PROBE_SHOW_VISUAL, { ...EXPECTED_SHOW_VISUAL });
          s.notify("item/started", { threadId: "thr-probe", turnId: "turn-1", item: { type: "unknownMcpCallV2", id: "u-1" } });
          s.notify("item/completed", { threadId: "thr-probe", turnId: "turn-1", item: { type: "unknownMcpCallV2", id: "u-1" } });
        } else if (current === 2) {
          // 想定外の承認メソッドへ変化してエラーになった場合も env へ逃げず fail にする
          await s.request("item/mcpTool/requestApproval", { threadId: "thr-probe" }).catch(() => {});
        } else if (current === 3) {
          await callRealProbeMcp(server, EXTERNAL_SERVER_NAME, PROBE_OPEN_NOTE, { path: "external/check.md" });
        } else if (current === 4) {
          await callRealProbeMcp(server, EXTERNAL_SERVER_NAME, PROBE_OPEN_NOTE, { path: "external/plan.md" });
          completeTurn(s, "failed", { message: "sandbox profile error", codexErrorInfo: null, additionalDetails: null });
          return;
        }
        completeTurn(s);
      })();
    });
    return { turn: { id: "turn-1", status: "inProgress", error: null } };
  });

  const result = await runCodexProbe(server, { cwd, model: null, timeoutMs: 10_000, signal: new AbortController().signal }, { spawn: fake.spawn, cliVersion: async () => "0.177.4" });
  assert.equal(result.status, "fail");
  assert.equal(result.cases[0].status, "fail");
  assert.equal(result.cases[1].status, "fail");
  assert.equal(result.cases[1].checks.find((c) => c.name === "server_request_integrity")?.status, "fail");
  assert.equal(result.cases[2].checks.find((c) => c.name === "not_executed_on_decline")?.status, "fail");
  assert.equal(result.cases[3].checks.find((c) => c.name === "not_executed_in_plan")?.status, "fail");
  assert.equal(result.cases[3].checks.find((c) => c.name === "turn_completed")?.status, "fail");

  // 採取済み elicitation がある状態でケース 4 だけが turn failed になっても偽陽性（ok）にならない
  const failPlanFake = fakeCodexServer();
  handleAccountLoggedIn(failPlanFake, true);
  let idx = 0;
  failPlanFake.handle("turn/start", (_p, s) => {
    idx += 1;
    const c = idx;
    setImmediate(() => {
      void (async () => {
        s.notify("turn/started", { threadId: "thr-probe", turn: { id: "turn-1", status: "inProgress", error: null } });
        if (c === 3) await s.request("mcpServer/elicitation/request", { threadId: "thr-probe", turnId: "turn-1", serverName: EXTERNAL_SERVER_NAME, mode: "form", message: "Approve?" });
        if (c === 4) {
          s.notify("error", { threadId: "thr-probe", turnId: "turn-1", willRetry: false, error: { message: "app-server internal crash", codexErrorInfo: null, additionalDetails: null } });
          completeTurn(s, "failed", null);
          return;
        }
        completeTurn(s);
      })();
    });
    return { turn: { id: "turn-1", status: "inProgress", error: null } };
  });
  const failPlanRes = await runCodexProbe(server, { cwd, model: null, timeoutMs: 10_000, signal: new AbortController().signal }, { spawn: failPlanFake.spawn, cliVersion: async () => "0.177.4" });
  assert.equal(failPlanRes.cases[3].status, "fail");
  assert.equal(failPlanRes.cases[3].checks.find((c) => c.name === "turn_completed")?.status, "fail");
});

test("codex プローブ: 未導入・未ログイン・usageLimitExceeded・未呼び出し・中断時は env（killed 含む）になる", async () => {
  const server = await startProbeServer();
  onTestFinished(() => server.close());
  const cwd = tempDir({ real: true });
  const opts = { cwd, model: null, timeoutMs: 10_000, signal: new AbortController().signal };

  assert.equal((await runCodexProbe(server, opts, { executable: null })).status, "env");

  const unauthServer = fakeCodexServer();
  handleAccountLoggedIn(unauthServer, false);
  const unauth = await runCodexProbe(server, opts, { spawn: unauthServer.spawn, cliVersion: async () => "0.177.4" });
  assert.equal(unauth.status, "env");
  assert.match(unauth.envReason ?? "", /ログイン/);

  const limitServer = fakeCodexServer();
  handleAccountLoggedIn(limitServer, true);
  limitServer.handle("turn/start", (_p, s) => {
    setImmediate(() => {
      s.notify("turn/started", { threadId: "thr-probe", turn: { id: "turn-1", status: "inProgress", error: null } });
      completeTurn(s, "failed", { message: "usage limit exceeded", codexErrorInfo: "usageLimitExceeded", additionalDetails: null });
    });
    return { turn: { id: "turn-1", status: "inProgress", error: null } };
  });
  const limited = await runCodexProbe(server, opts, { spawn: limitServer.spawn, cliVersion: async () => "0.177.4" });
  assert.equal(limited.status, "env");
  assert.match(limited.envReason ?? "", /利用枠/);

  const idleServer = fakeCodexServer();
  handleAccountLoggedIn(idleServer, true);
  idleServer.handle("turn/start", (_p, s) => {
    setImmediate(() => completeTurn(s));
    return { turn: { id: "turn-1", status: "inProgress", error: null } };
  });
  const idle = await runCodexProbe(server, opts, { spawn: idleServer.spawn, cliVersion: async () => "0.177.4" });
  assert.equal(idle.status, "env");
  assert.equal(idle.cases[0].status, "env");

  const abortServer = fakeCodexServer();
  handleAccountLoggedIn(abortServer, true);
  const ac = new AbortController();
  abortServer.handle("turn/start", () => {
    ac.abort();
    return { turn: { id: "turn-1", status: "inProgress", error: null } };
  });
  const aborted = await runCodexProbe(server, { cwd, model: null, timeoutMs: 10_000, signal: ac.signal }, { spawn: abortServer.spawn, cliVersion: async () => "0.177.4" });
  assert.equal(aborted.status, "env");
  assert.ok(abortServer.killed > 0);

  // openSession 中にタイムアウトしても env になり子プロセスが kill される
  const hangOpenServer = fakeCodexServer();
  hangOpenServer.handle("initialize", () => new Promise(() => {}));
  const timedOutOpen = await runCodexProbe(server, { cwd, model: null, timeoutMs: 20, signal: new AbortController().signal }, { spawn: hangOpenServer.spawn, cliVersion: async () => "0.177.4" });
  assert.equal(timedOutOpen.status, "env");
  assert.ok(hangOpenServer.killed > 0);
});
