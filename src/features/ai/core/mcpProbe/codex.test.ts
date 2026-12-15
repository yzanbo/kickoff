// Codex（codex app-server）プローブの単体テスト（偽の app-server + 実仮 HTTP MCP サーバー）
import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { onTestFinished, test } from "vitest";
import { fakeCodexServer, type FakeCodexServer } from "@/features/ai/core/testing/fakeStdioServer";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { runCodexProbe } from "./codex";
import { startProbeServer, type ProbeServer } from "./server";
import {
  CORE_SERVER_NAME,
  EXTERNAL_SERVER_NAME,
  PROBE_OPEN_NOTE,
  PROBE_SHOW_VISUAL,
} from "./types";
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
  assert.deepEqual(fake.spawned[0].args, ["app-server", "-c", "features.memories=false"]);
  assert.equal(fake.spawned[0].env.OPENAI_API_KEY, undefined);
  assert.equal(fake.spawned[0].env.CODEX_API_KEY, undefined);

  const threadStart = fake.requests.find((r) => r.method === "thread/start")?.params;
  assert.equal(threadStart.ephemeral, true);
  assert.equal(threadStart.approvalsReviewer, "user");
  assert.deepEqual(threadStart.config.projects, { [cwd]: { trust_level: "trusted" } });
  assert.equal(threadStart.config[`mcp_servers.${CORE_SERVER_NAME}`].tools.show_visual.approval_mode, "approve");
  assert.equal(result.cases[0].rawSummary.visualId, "v-prb00001");
  assert.ok(Array.isArray(result.cases[0].rawEvents) && result.cases[0].rawEvents.length > 0);
});

test("codex プローブ: tool_result の visual_id 欠落・item.error で判定 NG になる", async () => {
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
          s.notify("item/started", { threadId: "thr-probe", turnId: "turn-1", item: { type: "mcpToolCall", id: "mc-1", server: CORE_SERVER_NAME, tool: PROBE_SHOW_VISUAL, arguments: { ...EXPECTED_SHOW_VISUAL }, status: "inProgress", result: null, error: null } });
          await callRealProbeMcp(server, CORE_SERVER_NAME, PROBE_SHOW_VISUAL, { ...EXPECTED_SHOW_VISUAL });
          // item.error かつ visual_id 欠落
          s.notify("item/completed", { threadId: "thr-probe", turnId: "turn-1", item: { type: "mcpToolCall", id: "mc-1", server: CORE_SERVER_NAME, tool: PROBE_SHOW_VISUAL, arguments: { ...EXPECTED_SHOW_VISUAL }, status: "failed", result: null, error: { message: "broken output" } } });
          s.notify("item/started", { threadId: "thr-probe", turnId: "turn-1", item: { type: "mcpToolCall", id: "mc-2", server: CORE_SERVER_NAME, tool: PROBE_OPEN_NOTE, arguments: { ...EXPECTED_OPEN_NOTE }, status: "inProgress", result: null, error: null } });
          const openText = await callRealProbeMcp(server, CORE_SERVER_NAME, PROBE_OPEN_NOTE, { ...EXPECTED_OPEN_NOTE });
          s.notify("item/completed", { threadId: "thr-probe", turnId: "turn-1", item: { type: "mcpToolCall", id: "mc-2", server: CORE_SERVER_NAME, tool: PROBE_OPEN_NOTE, arguments: { ...EXPECTED_OPEN_NOTE }, status: "completed", result: { content: [{ type: "text", text: openText }] }, error: null } });
        } else if (current === 2) {
          await s.request("mcpServer/elicitation/request", { threadId: "thr-probe", turnId: "turn-1", serverName: CORE_SERVER_NAME, mode: "form", message: "Approve?" });
        } else if (current === 3) {
          await s.request("mcpServer/elicitation/request", { threadId: "thr-probe", turnId: "turn-1", serverName: EXTERNAL_SERVER_NAME, mode: "form", message: "Approve?" });
        }
        completeTurn(s);
      })();
    });
    return { turn: { id: "turn-1", status: "inProgress", error: null } };
  });

  const result = await runCodexProbe(server, { cwd, model: null, timeoutMs: 10_000, signal: new AbortController().signal }, { spawn: fake.spawn, cliVersion: async () => "0.177.4" });
  assert.equal(result.status, "fail");
  assert.equal(result.cases[0].status, "fail");
  assert.equal(result.cases[0].checks.find((c) => c.name === "show_visual_tool_result")?.status, "fail");
});

test("codex プローブ: 形式変化（未知 item.type や elicitation なし実行）を NG 検知する", async () => {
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
          // mcpToolCall 以外の未知 item.type で届き、tool_use が生成されない
          s.notify("item/started", { threadId: "thr-probe", turnId: "turn-1", item: { type: "unknownMcpCallV2", id: "u-1" } });
          s.notify("item/completed", { threadId: "thr-probe", turnId: "turn-1", item: { type: "unknownMcpCallV2", id: "u-1" } });
        } else if (current === 2) {
          await s.request("mcpServer/elicitation/request", { threadId: "thr-probe", turnId: "turn-1", serverName: CORE_SERVER_NAME, mode: "form", message: "Approve?" });
        } else if (current === 3) {
          // elicitation なしで外部ツールが実行されてしまったケース
          await callRealProbeMcp(server, EXTERNAL_SERVER_NAME, PROBE_OPEN_NOTE, { path: "external/check.md" });
        }
        completeTurn(s);
      })();
    });
    return { turn: { id: "turn-1", status: "inProgress", error: null } };
  });

  const result = await runCodexProbe(server, { cwd, model: null, timeoutMs: 10_000, signal: new AbortController().signal }, { spawn: fake.spawn, cliVersion: async () => "0.177.4" });
  assert.equal(result.status, "fail");
  assert.equal(result.cases[0].status, "fail");
  assert.equal(result.cases[2].status, "fail");
  assert.equal(result.cases[2].checks.find((c) => c.name === "not_executed_on_decline")?.status, "fail");
});

test("codex プローブ: 未導入・未ログイン・usageLimitExceeded は環境要因（env）になる", async () => {
  const server = await startProbeServer();
  onTestFinished(() => server.close());
  const cwd = tempDir({ real: true });
  const opts = { cwd, model: null, timeoutMs: 10_000, signal: new AbortController().signal };

  const missing = await runCodexProbe(server, opts, { executable: null });
  assert.equal(missing.status, "env");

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
});
