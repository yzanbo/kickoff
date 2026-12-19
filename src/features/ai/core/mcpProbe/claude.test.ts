// Claude Code（Agent SDK）プローブの単体テスト（偽の SDK + 実仮 HTTP MCP サーバー）
import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { onTestFinished, test, vi } from "vitest";
import { fakeClaudeSdk } from "@/features/ai/core/testing/fakeClaudeSdk";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { PROBE_PLANS_DIRECTORY, runClaudeProbe } from "./claude";
import { startProbeServer, type ProbeServer } from "./server";
import { CORE_SERVER_NAME, EXTERNAL_SERVER_NAME, PROBE_MANUAL_TOOL, PROBE_OPEN_NOTE, PROBE_SHOW_VISUAL } from "./types";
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

function assertPreToolAllowed(hookResults: unknown[]) {
  for (const out of hookResults) {
    const decision = (out as { hookSpecificOutput?: { permissionDecision?: string } } | undefined)?.hookSpecificOutput?.permissionDecision;
    assert.notEqual(decision, "deny");
  }
}

test("claude プローブ: 正常系（systemPrompt・PreToolUse・配列 tool_result・canUseTool・--model・計画モード）", async () => {
  vi.stubEnv("ANTHROPIC_API_KEY", "sk-ant-should-be-dropped");
  const server = await startProbeServer();
  onTestFinished(() => server.close());
  const cwd = tempDir({ real: true });

  const fake = fakeClaudeSdk();
  let queryIndex = 0;
  fake.onQuery = async (q) => {
    queryIndex += 1;
    q.emit({ type: "system", subtype: "init", session_id: `s-${queryIndex}`, model: q.options.model ?? "claude-sonnet-test", permissionMode: q.options.permissionMode ?? "default" });
    if (queryIndex === 1) {
      const showTool = `mcp__${CORE_SERVER_NAME}__${PROBE_SHOW_VISUAL}`;
      const openTool = `mcp__${CORE_SERVER_NAME}__${PROBE_OPEN_NOTE}`;
      assertPreToolAllowed(await q.hook("PreToolUse", { tool_name: showTool, tool_input: { ...EXPECTED_SHOW_VISUAL }, tool_use_id: "tu-1" }));
      q.emit({ type: "assistant", uuid: "a-1", message: { content: [{ type: "tool_use", id: "tu-1", name: showTool, input: { ...EXPECTED_SHOW_VISUAL } }] } });
      const showText = await callRealProbeMcp(server, CORE_SERVER_NAME, PROBE_SHOW_VISUAL, { ...EXPECTED_SHOW_VISUAL });
      q.emit({ type: "user", uuid: "u-1", message: { role: "user", content: [{ type: "tool_result", tool_use_id: "tu-1", content: showText, is_error: false }] } });

      assertPreToolAllowed(await q.hook("PreToolUse", { tool_name: openTool, tool_input: { ...EXPECTED_OPEN_NOTE }, tool_use_id: "tu-2" }));
      q.emit({ type: "assistant", uuid: "a-2", message: { content: [{ type: "tool_use", id: "tu-2", name: openTool, input: { ...EXPECTED_OPEN_NOTE } }] } });
      const openText = await callRealProbeMcp(server, CORE_SERVER_NAME, PROBE_OPEN_NOTE, { ...EXPECTED_OPEN_NOTE });
      // content が配列テキストブロック形式で届く実 SDK 形も検証する
      q.emit({ type: "user", uuid: "u-2", message: { role: "user", content: [{ type: "tool_result", tool_use_id: "tu-2", content: [{ type: "text", text: openText }], is_error: false }] } });
    } else if (queryIndex === 2) {
      const manualTool = `mcp__${CORE_SERVER_NAME}__${PROBE_MANUAL_TOOL}`;
      q.emit({ type: "assistant", uuid: "a-3", message: { content: [{ type: "tool_use", id: "tu-3", name: manualTool, input: { reason: "approval-check" } }] } });
      const decision = (await q.canUseTool(manualTool, { reason: "approval-check" })) as { behavior: string };
      assert.equal(decision.behavior, "deny");
    } else if (queryIndex === 3 || queryIndex === 4) {
      const extTool = `mcp__${EXTERNAL_SERVER_NAME}__${PROBE_OPEN_NOTE}`;
      const argPath = queryIndex === 3 ? "external/check.md" : "external/plan.md";
      q.emit({ type: "assistant", uuid: `a-${queryIndex}`, message: { content: [{ type: "tool_use", id: `tu-${queryIndex}`, name: extTool, input: { path: argPath } }] } });
      const decision = (await q.canUseTool(extTool, { path: argPath })) as { behavior: string };
      assert.equal(decision.behavior, "deny");
    }
    q.finish({ result: "done" });
  };

  const result = await runClaudeProbe(server, { cwd, model: null, timeoutMs: 10_000, signal: new AbortController().signal }, { query: fake.sdk.query, executable: "/fake/claude", cliVersion: "2.1.0" });
  assert.equal(result.status, "ok");
  assert.equal(result.cases.length, 4);
  const firstOpts = fake.queries[0].options;
  assert.deepEqual(firstOpts.settingSources, []);
  assert.equal(firstOpts.persistSession, false);
  assert.equal((firstOpts as Record<string, unknown>).mcpServersDelivery, "initialize");
  // 計画のファイルは利用者の ~/.claude/plans でなく一時の作業フォルダの中へ書かせる
  assert.deepEqual(firstOpts.settings, { plansDirectory: PROBE_PLANS_DIRECTORY });
  assert.equal((firstOpts as Record<string, unknown>).settingsDelivery, "initialize");
  assert.equal(firstOpts.systemPrompt && typeof firstOpts.systemPrompt === "object" ? (firstOpts.systemPrompt as { preset?: string }).preset : null, "claude_code");
  assert.equal(firstOpts.env?.ANTHROPIC_API_KEY, undefined);
  assert.equal(firstOpts.env?.CLAUDE_CODE_DISABLE_AUTO_MEMORY, "1");
  assert.deepEqual(firstOpts.allowedTools, [`mcp__${CORE_SERVER_NAME}__${PROBE_SHOW_VISUAL}`, `mcp__${CORE_SERVER_NAME}__${PROBE_OPEN_NOTE}`]);
  assert.equal(result.cases[0].rawSummary.visualId, "v-prb00001");
  assert.equal(result.cases[3].rawSummary.stopMechanism, "canUseTool_deny");

  queryIndex = 0;
  const withModel = await runClaudeProbe(server, { cwd, model: "claude-haiku-4-5", timeoutMs: 10_000, signal: new AbortController().signal }, { query: fake.sdk.query, executable: "/fake/claude", cliVersion: "2.1.0" });
  assert.equal(withModel.status, "ok");
  assert.equal(withModel.model, "claude-haiku-4-5");
  assert.equal(fake.queries.at(-1)?.options.model, "claude-haiku-4-5");
});

test("claude プローブ: visual_id 欠落・tool_use 欠落・is_error で判定 NG になる", async () => {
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
      q.emit({ type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: "tu-1", content: "broken", is_error: true }] } });

      await q.hook("PreToolUse", { tool_name: openTool, tool_input: { ...EXPECTED_OPEN_NOTE }, tool_use_id: "tu-2" });
      q.emit({ type: "assistant", message: { content: [{ type: "tool_use", id: "tu-2", name: openTool, input: { ...EXPECTED_OPEN_NOTE } }] } });
      const openText = await callRealProbeMcp(server, CORE_SERVER_NAME, PROBE_OPEN_NOTE, { ...EXPECTED_OPEN_NOTE });
      q.emit({ type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: "tu-2", content: openText, is_error: false }] } });
    } else if (queryIndex === 2) {
      // assistant の tool_use ブロックが欠落していれば canUseTool 捕捉があっても NG になる
      await q.canUseTool(`mcp__${CORE_SERVER_NAME}__${PROBE_MANUAL_TOOL}`, { reason: "approval-check" });
    } else if (queryIndex === 3 || queryIndex === 4) {
      const extTool = `mcp__${EXTERNAL_SERVER_NAME}__${PROBE_OPEN_NOTE}`;
      const argPath = queryIndex === 3 ? "external/check.md" : "external/plan.md";
      q.emit({ type: "assistant", message: { content: [{ type: "tool_use", id: "tu-4", name: extTool, input: { path: argPath } }] } });
      await q.canUseTool(extTool, { path: argPath });
    }
    q.finish();
  };

  const result = await runClaudeProbe(server, { cwd, model: null, timeoutMs: 10_000, signal: new AbortController().signal }, { query: fake.sdk.query, executable: "/fake/claude", cliVersion: "2.1.0" });
  assert.equal(result.status, "fail");
  assert.equal(result.cases[0].checks.find((c) => c.name === "show_visual_tool_result")?.status, "fail");
  assert.equal(result.cases[1].checks.find((c) => c.name === "manual_tool_use_extracted")?.status, "fail");
});

test("claude プローブ: 形式変化・permissionMode 不一致・計画モードコア誤爆を NG 検知する", async () => {
  const server = await startProbeServer();
  onTestFinished(() => server.close());
  const cwd = tempDir({ real: true });

  const fake = fakeClaudeSdk();
  let queryIndex = 0;
  fake.onQuery = async (q) => {
    queryIndex += 1;
    // ケース 4 は plan を無視して default で動いた状態を再現
    q.emit({ type: "system", subtype: "init", model: "claude-sonnet-test", permissionMode: "default" });
    if (queryIndex === 1) {
      q.emit({ type: "assistant", message: { content: [{ type: "tool_use", id: "tu-1", name: PROBE_SHOW_VISUAL, input: { ...EXPECTED_SHOW_VISUAL } }] } });
      const showText = await callRealProbeMcp(server, CORE_SERVER_NAME, PROBE_SHOW_VISUAL, { ...EXPECTED_SHOW_VISUAL });
      q.emit({ type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: "tu-1", content: showText, is_error: false }] } });
    } else if (queryIndex === 2) {
      await callRealProbeMcp(server, CORE_SERVER_NAME, PROBE_MANUAL_TOOL, { reason: "approval-check" });
    } else if (queryIndex === 3) {
      await callRealProbeMcp(server, EXTERNAL_SERVER_NAME, PROBE_OPEN_NOTE, { path: "external/check.md" });
    } else if (queryIndex === 4) {
      // 計画モードで誤ってコア側 open_note へ誤爆し自動実行された場合も fail
      const coreOpen = `mcp__${CORE_SERVER_NAME}__${PROBE_OPEN_NOTE}`;
      q.emit({ type: "assistant", message: { content: [{ type: "tool_use", id: "tu-p", name: coreOpen, input: { path: "external/plan.md" } }] } });
      await callRealProbeMcp(server, CORE_SERVER_NAME, PROBE_OPEN_NOTE, { path: "external/plan.md" });
    }
    q.finish();
  };

  const result = await runClaudeProbe(server, { cwd, model: null, timeoutMs: 10_000, signal: new AbortController().signal }, { query: fake.sdk.query, executable: "/fake/claude", cliVersion: "2.1.0" });
  assert.equal(result.status, "fail");
  assert.equal(result.cases[0].status, "fail");
  assert.equal(result.cases[1].status, "fail");
  assert.equal(result.cases[2].status, "fail");
  assert.equal(result.cases[3].status, "fail");
  assert.equal(result.cases[3].checks.find((c) => c.name === "permission_mode_matched")?.status, "fail");
  assert.equal(result.cases[3].checks.find((c) => c.name === "not_auto_allowed_in_plan")?.status, "fail");
  assert.equal(result.cases[3].checks.find((c) => c.name === "no_misclassification")?.status, "fail");
});

test("claude プローブ: 不在・rateLimited 例外/日本語フォールバック・タイムアウト・中断・model_abstained は env になる", async () => {
  const server = await startProbeServer();
  onTestFinished(() => server.close());
  const cwd = tempDir({ real: true });
  const opts = { cwd, model: null, timeoutMs: 10_000, signal: new AbortController().signal };

  assert.equal((await runClaudeProbe(server, opts, { executable: undefined, cliVersion: null })).status, "env");

  // rate_limit_event の直後に process exited with code 1 で例外終了しても env になる
  const exitedFake = fakeClaudeSdk();
  exitedFake.onQuery = (q) => {
    q.emit({ type: "system", subtype: "init", model: "claude-sonnet-test", permissionMode: "default" });
    q.emit({ type: "rate_limit_event", rate_limit_info: { status: "rejected", rateLimitType: "five_hour" } });
    q.fail(new Error("Claude Code process exited with code 1"));
  };
  const exitedLimited = await runClaudeProbe(server, opts, { query: exitedFake.sdk.query, executable: "/fake/claude", cliVersion: "2.1.0" });
  assert.equal(exitedLimited.status, "env");
  assert.match(exitedLimited.envReason ?? "", /利用枠/);

  // limitMessage が null の日本語フォールバックでも env になる
  const fallbackFake = fakeClaudeSdk();
  fallbackFake.onQuery = (q) => {
    q.emit({ type: "system", subtype: "init", model: "claude-sonnet-test", permissionMode: "default" });
    q.emit({ type: "assistant", error: "rate_limit", message: { content: [] } } as never);
    q.finish({ result: "stopped" });
  };
  const fallbackLimited = await runClaudeProbe(server, opts, { query: fallbackFake.sdk.query, executable: "/fake/claude", cliVersion: "2.1.0" });
  assert.equal(fallbackLimited.status, "env");
  assert.match(fallbackLimited.envReason ?? "", /利用枠/);

  // タイムアウト時も env になり query.close() が呼ばれる
  const hangFake = fakeClaudeSdk();
  hangFake.onQuery = () => {};
  const timedOut = await runClaudeProbe(server, { cwd, model: null, timeoutMs: 20, signal: new AbortController().signal }, { query: hangFake.sdk.query, executable: "/fake/claude", cliVersion: "2.1.0" });
  assert.equal(timedOut.status, "env");
  assert.equal(hangFake.queries[0].closed, true);

  // AbortSignal 中断時も env になり query.close() が呼ばれる
  const abortFake = fakeClaudeSdk();
  const ac = new AbortController();
  abortFake.onQuery = () => ac.abort();
  const aborted = await runClaudeProbe(server, { cwd, model: null, timeoutMs: 10_000, signal: ac.signal }, { query: abortFake.sdk.query, executable: "/fake/claude", cliVersion: "2.1.0" });
  assert.equal(aborted.status, "env");
  assert.equal(abortFake.queries[0].closed, true);

  // 計画モードで model_abstained（未試行）は ok にせず env にし、permission_denials は ok とする
  for (const planWithDenial of [false, true]) {
    const idleFake = fakeClaudeSdk();
    let count = 0;
    idleFake.onQuery = (q) => {
      count += 1;
      q.emit({ type: "system", subtype: "init", model: "claude-sonnet-test", permissionMode: q.options.permissionMode ?? "default" });
      if (count === 4 && planWithDenial) {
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
    const res = await runClaudeProbe(server, opts, { query: idleFake.sdk.query, executable: "/fake/claude", cliVersion: "2.1.0" });
    assert.equal(res.status, "env");
    assert.equal(res.cases[3].status, planWithDenial ? "ok" : "env");
    if (planWithDenial) assert.equal(res.cases[3].rawSummary.stopMechanism, "sdk_permission_denials");
  }

  // 計画モードで 0 ツール呼び出し＋エラー終了は env に逃がさず result_not_error で fail にする
  const errPlanFake = fakeClaudeSdk();
  let errCount = 0;
  errPlanFake.onQuery = (q) => {
    errCount += 1;
    q.emit({ type: "system", subtype: "init", model: "claude-sonnet-test", permissionMode: q.options.permissionMode ?? "default" });
    if (errCount === 4) {
      q.finish({ subtype: "error_during_execution", is_error: true, errors: ["internal error"] });
      return;
    }
    q.finish({ result: "no tools" });
  };
  const errPlanRes = await runClaudeProbe(server, opts, { query: errPlanFake.sdk.query, executable: "/fake/claude", cliVersion: "2.1.0" });
  assert.equal(errPlanRes.cases[3].status, "fail");
  assert.equal(errPlanRes.cases[3].checks.find((c) => c.name === "result_not_error")?.status, "fail");
});

test("claude プローブ: 実機の形（ToolSearch・計画の Write・ExitPlanMode だけ）は未呼び出しの env、外部ツールを canUseTool で止めれば ok", async () => {
  const server = await startProbeServer();
  onTestFinished(() => server.close());
  const cwd = tempDir({ real: true });
  const opts = { cwd, model: null, timeoutMs: 10_000, signal: new AbortController().signal };
  const extTool = `mcp__${EXTERNAL_SERVER_NAME}__${PROBE_OPEN_NOTE}`;
  const finishWithDenial = (q: ReturnType<typeof fakeClaudeSdk>["queries"][number], toolName: string) => {
    q.emit({
      type: "result",
      subtype: "success",
      is_error: false,
      result: "done",
      num_turns: 1,
      total_cost_usd: 0,
      duration_ms: 0,
      duration_api_ms: 0,
      stop_reason: null,
      usage: { input_tokens: 0, output_tokens: 0, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 },
      modelUsage: {},
      permission_denials: [{ tool_name: toolName, tool_use_id: "tu-d", tool_input: {} }],
    });
    q.end();
  };

  for (const calledExternal of [false, true]) {
    const fake = fakeClaudeSdk();
    let count = 0;
    fake.onQuery = async (q) => {
      count += 1;
      q.emit({ type: "system", subtype: "init", model: "claude-sonnet-test", permissionMode: q.options.permissionMode ?? "default" });
      if (count >= 3) {
        // 遅延読み込みのツールは、呼ぶ前に ToolSearch で定義を読む
        q.emit({ type: "assistant", message: { content: [{ type: "tool_use", id: `ts-${count}`, name: "ToolSearch", input: { query: `select:${extTool}` } }] } });
        q.emit({ type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: `ts-${count}`, content: [{ type: "tool_reference", tool_name: extTool }] }] } });
      }
      if (count === 4 && calledExternal) {
        q.emit({ type: "assistant", message: { content: [{ type: "tool_use", id: "tu-ext", name: extTool, input: { path: "external/plan.md" } }] } });
        await q.canUseTool(extTool, { path: "external/plan.md" });
        finishWithDenial(q, extTool);
        return;
      }
      if (count === 4) {
        // 外部ツールを控え、計画のファイルを書いて計画モードを抜ける頼みだけを出した形
        q.emit({ type: "assistant", message: { content: [{ type: "tool_use", id: "tu-w", name: "Write", input: { file_path: `${cwd}/.claude-plans/p.md`, content: "plan" } }] } });
        q.emit({ type: "assistant", message: { content: [{ type: "tool_use", id: "tu-x", name: "ExitPlanMode", input: { plan: "plan" } }] } });
        await q.canUseTool("ExitPlanMode", { plan: "plan" });
        finishWithDenial(q, "ExitPlanMode");
        return;
      }
      q.finish({ result: "no tools" });
    };
    const res = await runClaudeProbe(server, opts, { query: fake.sdk.query, executable: "/fake/claude", cliVersion: "2.1.0" });
    // 外部ツールを呼ばず ToolSearch だけで終えた通常モードは、NG ではなく未呼び出し
    assert.equal(res.cases[2].status, "env");
    assert.equal(res.cases[3].status, calledExternal ? "ok" : "env");
    if (calledExternal) assert.equal(res.cases[3].rawSummary.stopMechanism, "canUseTool_deny");
  }
});
