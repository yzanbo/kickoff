// Claude のプロバイダーの実行（run）を偽の SDK で確かめる（本物の Claude Code・アカウントは使わない）
import { test, vi } from "vitest";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { ApprovalReply } from "@shared/ai/approvals";
import { PERMISSION_MODES } from "@shared/settings/types";
import { fakeClaudeSdk, type FakeClaudeSdk } from "@/features/ai/core/testing/fakeClaudeSdk";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { until } from "@/app/core/testing/testCore";
import { withGate } from "@/app/core/testing/testGate";
import type { ApprovalRequest } from "@/features/ai/core/providers/types";
import { chatToolEndpoint, recorder, turnParams } from "@/features/ai/core/providers/testing/contract";
import { settle } from "@shared/foundation/testing/async";
import { createFakeScheduler } from "@shared/foundation/testing/fakeScheduler";
import { ASK_TIMEOUT_MS } from "@/features/ai/core/providers/shared/turnLifecycle";
import { ClaudeProvider } from "./provider";

const provider = (fake: FakeClaudeSdk) => new ClaudeProvider({ sdk: fake.sdk, executable: "claude" });
const signal = () => new AbortController().signal;
const usage = (input: number) => ({ input_tokens: input, output_tokens: 0, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 });
/** query が呼ばれるまで待って、その記録を返す */
async function nextQuery(fake: FakeClaudeSdk, index = 0) {
  await until(() => fake.queries.length > index);
  return fake.queries[index];
}

test("実行の記録: ツールの結果の形・init のセッション・最後のメッセージ・コンテキストを返し、指示は promptId を uuid に、文脈はシステムプロンプトに足して渡す", async () => {
  const fake = fakeClaudeSdk();
  fake.onQuery = (q) => {
    q.emit({ type: "system", subtype: "init", session_id: "s-1", model: "claude-test", permissionMode: "default" });
    q.emit({ type: "assistant", uuid: "m-1", message: { content: [{ type: "tool_use", id: "t-1", name: "Bash", input: { command: "ls" } }], usage: usage(100) } });
    q.emit({ type: "user", uuid: "m-2", message: { role: "user", content: [{ type: "tool_result", tool_use_id: "t-1", content: "a.ts" }] } });
    q.emit({ type: "assistant", uuid: "m-3", message: { content: [{ type: "text", text: "できました" }], usage: usage(150) } });
    q.finish({ result: "できました" });
  };
  const rec = recorder();
  const result = await provider(fake).run(turnParams(), rec.cb, signal());
  assert.deepEqual(rec.events[2], { type: "tool_result", tool_use_id: "t-1", content: "a.ts", is_error: false });
  assert.equal(result.sessionId, "s-1");
  assert.equal(result.lastMessageId, "m-3");
  assert.deepEqual(result.context, { tokens: 150, window: 200_000 });
  const [q] = fake.queries;
  assert.deepEqual(
    q.received.map((m) => [m.message.content, m.uuid]),
    [["やって", "u-1"]],
  );
  assert.deepEqual(q.options.systemPrompt, { type: "preset", preset: "claude_code", append: "Kickoff の文脈" });
  assert.equal(q.options.pathToClaudeCodeExecutable, "claude");
});

test("続き: 存在しないセッションで断られたら resumeSessionMissing を返す", async () => {
  const fake = fakeClaudeSdk();
  const p = provider(fake);
  const message = "No conversation found with session ID: s-gone";
  fake.onQuery = (q) => {
    q.emit({ type: "result", subtype: "error_during_execution", is_error: true, errors: [message], session_id: "s-gone" });
    q.fail(new Error(`Claude Code returned an error result: ${message}`));
  };
  const missing = await p.run(turnParams({ resumeSessionId: "s-gone" }), recorder().cb, signal());
  assert.equal(missing.status, "failed");
  assert.equal(missing.resumeSessionMissing, true);
});

test("守り: フックを飛ばす git・自分を止めるコマンドは、権限モードによらず PreToolUse のフック（守りの門）が断る", async () => {
  const self = { pids: [4242], dataDir: "/tmp/kickoff-self-test", port: 4317, appName: "Kickoff", guard: { killByName: /\b(pkill|killall)\b/, scripting: { pattern: /\bosascript\b/, label: "AppleScript" } } };
  const commands = ["git commit --no-verify -m x", "kill -TERM 4242", "ls"];
  for (const permissionMode of PERMISSION_MODES) {
    const fake = fakeClaudeSdk();
    const denied: Record<string, boolean> = {};
    fake.onQuery = async (q) => {
      for (const command of commands) {
        const outputs = await q.hook("PreToolUse", { hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command }, tool_use_id: "t-1" });
        denied[command] = outputs.some((o) => (o as { hookSpecificOutput?: { permissionDecision?: string } }).hookSpecificOutput?.permissionDecision === "deny");
      }
      q.finish();
    };
    await provider(fake).run(withGate(turnParams({ permissionMode }), undefined, signal(), { deleteGuard: true }, self), recorder().cb, signal());
    assert.deepEqual(denied, { "git commit --no-verify -m x": true, "kill -TERM 4242": true, ls: false }, permissionMode);
  }
});

test("守りのフック: PreToolUse は matcher のない 1 つで、承認カードを待つ長さの待ち時間を渡す。守りが何も言わない Read は聞かずにすぐ答える", async () => {
  const fake = fakeClaudeSdk();
  const asked: unknown[] = [];
  let read: unknown[] = [];
  fake.onQuery = async (q) => {
    read = await q.hook("PreToolUse", { hook_event_name: "PreToolUse", tool_name: "Read", tool_input: { file_path: "/w/a.ts" }, tool_use_id: "t-1" });
    q.finish();
  };
  const ask = async (req: ApprovalRequest) => (asked.push(req), new Promise<ApprovalReply>(() => {}));
  await provider(fake).run(withGate(turnParams({ cwd: tempDir({ real: true }) }), ask, signal(), { deleteGuard: true }), recorder().cb, signal());
  // 守りのフックのあとに、実際の推論の深さを見るだけのフック（effortHook.ts）が並ぶ
  const [matcher, effortMatcher, ...rest] = fake.queries[0].options.hooks?.PreToolUse ?? [];
  assert.equal(rest.length, 0);
  assert.equal(matcher?.matcher, undefined);
  assert.ok((matcher?.timeout ?? 0) >= 24 * 60 * 60);
  assert.equal(effortMatcher?.matcher, undefined);
  assert.deepEqual(read, [{}, {}]);
  assert.equal(asked.length, 0);
});

test("実際の推論の深さ: フックの effort をメイン・サブエージェントごとに、変わったときだけ記録 effort に残し、答えは変えない", async () => {
  const fake = fakeClaudeSdk();
  const answers: unknown[] = [];
  const pre = (input: Record<string, unknown>) => fake.queries[0].hook("PreToolUse", { tool_name: "Read", tool_input: { file_path: "/w/a.ts" }, tool_use_id: "t", ...input });
  fake.onQuery = async (q) => {
    answers.push(...(await pre({ effort: { level: "high" } })));
    answers.push(...(await pre({ effort: { level: "high" } })));
    answers.push(...(await pre({ effort: { level: "medium" }, agent_id: "agent-1" })));
    answers.push(...(await pre({})));
    answers.push(...(await pre({ effort: { level: "low" } })));
    q.finish();
  };
  const rec = recorder();
  await provider(fake).run(withGate(turnParams({ cwd: tempDir({ real: true }) }), async () => ({ action: "allow" }), signal()), rec.cb, signal());
  assert.deepEqual(
    rec.events.filter((e) => e.type === "effort"),
    [
      { type: "effort", level: "high" },
      { type: "effort", level: "medium", agent_id: "agent-1" },
      { type: "effort", level: "low" },
    ],
  );
  assert.ok(answers.every((a) => typeof a === "object" && a !== null));
});

test("承認: canUseTool が承認を聞き、許せば allow・断れば deny。砂場の中継のツールは聞かずに許す", async () => {
  const fake = fakeClaudeSdk();
  const results: unknown[] = [];
  fake.onQuery = async (q) => {
    results.push(await q.canUseTool("Bash", { command: "npm test" }));
    results.push(await q.canUseTool("Bash", { command: "rm x" }));
    results.push(await q.canUseTool("SandboxNetworkAccess", { host: "example.com" }));
    q.finish();
  };
  const rec = recorder((req) => (req.input.command === "rm x" ? { action: "deny", message: "やめて" } : { action: "allow" }));
  await provider(fake).run(turnParams(), rec.cb, signal());
  assert.deepEqual(
    rec.approvals.map((a) => [a.kind, a.toolName, a.input.command]),
    [
      ["permission", "Bash", "npm test"],
      ["permission", "Bash", "rm x"],
    ],
  );
  assert.deepEqual(results, [
    { behavior: "allow", updatedInput: { command: "npm test" } },
    { behavior: "deny", message: "やめて" },
    { behavior: "allow", updatedInput: { host: "example.com" } },
  ]);
});

test("tell と裏の作業: 足した発言は uuid 付きで入力に届き、stopTask で SDK の stopTask を呼ぶ", async () => {
  const fake = fakeClaudeSdk();
  fake.onQuery = () => {};
  const rec = recorder();
  const running = provider(fake).run(turnParams(), rec.cb, signal());
  const q = await nextQuery(fake);
  await until(() => rec.control() !== null && q.received.length === 1);
  rec.control()!.tell("追加の指示", "u-2");
  await until(() => q.received.length === 2);
  assert.equal(q.received[1].uuid, "u-2");
  await rec.control()!.stopTask("task-1");
  assert.deepEqual(q.stopTask, ["task-1"]);
  q.finish();
  await running;
});

test("作業場所の MCP を止める: .mcp.json の名前を設定の disabledMcpjsonServers に渡し、使うに変えたら同じ設定を setMcpServers で起動する（前に起動したものも一緒に）", async () => {
  const cwd = tempDir();
  const db = { command: "node", args: ["db.mjs"], env: { TOKEN: "${KICKOFF_TEST_UNSET_VAR:-none}" } };
  fs.writeFileSync(path.join(cwd, ".mcp.json"), JSON.stringify({ mcpServers: { db, web: { type: "http", url: "https://example.test/mcp" } } }));
  const fake = fakeClaudeSdk();
  fake.onQuery = () => {};
  const rec = recorder();
  const stoppedMcps = [
    { file: ".mcp.json", name: "db" },
    { file: ".mcp.json", name: "web" },
    { file: ".codex/config.toml", name: "other" },
  ];
  const running = provider(fake).run(turnParams({ cwd, stoppedMcps }), rec.cb, signal());
  const q = await nextQuery(fake);
  assert.deepEqual(q.options.settings, { ultracode: false, disabledMcpjsonServers: ["db", "web"] });
  await until(() => rec.control() !== null);
  rec.control()!.startMcps?.([{ file: ".mcp.json", name: "db" }]);
  rec.control()!.startMcps?.([
    { file: ".mcp.json", name: "web" },
    { file: ".mcp.json", name: "gone" },
  ]);
  await until(() => q.setMcpServers.length === 2);
  assert.deepEqual(q.setMcpServers[0], { db: { ...db, env: { TOKEN: "none" } } });
  assert.deepEqual(Object.keys(q.setMcpServers[1]!), ["db", "web"]);
  q.finish();
  await running;
});

test("MCP の様子: init で読んで知らせ（Kickoff の道具は除く）、つなぎ直しは reconnectMcpServer に頼んで読み直す", async () => {
  const fake = fakeClaudeSdk();
  fake.onQuery = (q) => {
    q.mcpStatus = [
      { name: "kickoff_chat", status: "connected", scope: "dynamic" },
      { name: "db", status: "failed", scope: "project", error: "boom" },
    ];
    q.emit({ type: "system", subtype: "init", model: "claude-test", permissionMode: "default" });
  };
  const rec = recorder();
  const running = provider(fake).run(turnParams({ tools: [chatToolEndpoint()] }), rec.cb, signal());
  await until(() => rec.mcps.length === 1);
  assert.deepEqual(rec.mcps[0], [{ name: "db", scope: "project", state: "failed", error: "boom" }]);
  const q = fake.queries[0]!;
  q.mcpStatus = [{ name: "db", status: "connected", scope: "project" }];
  rec.control()!.reconnectMcp?.("db");
  await until(() => rec.mcps.length === 3);
  assert.deepEqual(q.reconnectMcpServer, ["db"]);
  assert.deepEqual(rec.mcps.map((list) => list[0]!.state), ["failed", "pending", "connected"]);
  q.finish();
  await running;
});

test("結果を返さずに終わったら failed", async () => {
  const fake = fakeClaudeSdk();
  fake.onQuery = (q) => {
    q.emit({ type: "system", subtype: "init", model: "claude-test", permissionMode: "default" });
    q.end();
  };
  const ended = await provider(fake).run(turnParams(), recorder().cb, signal());
  assert.equal(ended.status, "failed");
  assert.equal(ended.error, "エージェントが結果を返さずに終了しました");
});

test("失敗の分類: 応答のない再試行のあとの失敗は通信の切断、使用枠で断られたあとの失敗は枠が戻る時刻を付ける", async () => {
  const fake = fakeClaudeSdk();
  fake.onQuery = (q) => {
    q.emit({ type: "system", subtype: "api_retry", attempt: 1, max_retries: 10, retry_delay_ms: 500, error_status: null, error: "unknown" });
    q.fail(new Error("Claude Code process exited with code 1"));
  };
  const rec = recorder();
  const offline = await provider(fake).run(turnParams(), rec.cb, signal());
  assert.equal(offline.status, "failed");
  assert.equal(offline.network, true);
  assert.equal(rec.retries[0]?.attempt, 1);

  const resetsAt = 1_900_000_000;
  fake.onQuery = (q) => {
    q.emit({ type: "rate_limit_event", rate_limit_info: { status: "rejected", resetsAt } });
    q.fail(new Error("Claude Code process exited with code 1"));
  };
  const limited = await provider(fake).run(turnParams(), recorder().cb, signal());
  assert.equal(limited.status, "failed");
  assert.equal(limited.network, false);
  assert.deepEqual(limited.usageLimit, { resetsAt: new Date(resetsAt * 1000).toISOString() });
});

test("AI の操作ツールの接続先は initialize で渡し、聞かずに使わせるツールを許す。API キーの設定がなければ環境変数にキーがない", async () => {
  vi.stubEnv("ANTHROPIC_API_KEY", "sk-ant-from-shell");
  vi.stubEnv("KICKOFF_ALLOW_API_KEY", undefined);
  const fake = fakeClaudeSdk();
  const tools = [{ name: "kickoff_chat", url: "http://127.0.0.1:9/mcp/kickoff_chat", headers: { Authorization: "Bearer secret-key" }, autoAllow: ["list_family_chats"] }];
  await provider(fake).run(turnParams({ tools }), recorder().cb, signal());
  const { options } = fake.queries[0];
  assert.equal(options.mcpServersDelivery, "initialize");
  assert.equal(options.settingsDelivery, "initialize");
  assert.deepEqual(options.mcpServers, { kickoff_chat: { type: "http", url: tools[0].url, headers: { Authorization: "Bearer secret-key" } } });
  assert.ok(options.allowedTools?.includes("mcp__kickoff_chat__list_family_chats"));
  assert.equal(options.env?.ANTHROPIC_API_KEY, undefined);
  assert.equal(options.env?.CLAUDE_CODE_DISABLE_AUTO_MEMORY, "1");
});

test("圧縮: 区切りの post_tokens を作業の終わりを待たずに context で知らせ、圧縮前指示があるときだけ PreCompact のフックを入れる", async () => {
  const fake = fakeClaudeSdk();
  fake.onQuery = (q) => {
    q.emit({ type: "system", subtype: "compact_boundary", compact_metadata: { trigger: "auto", pre_tokens: 180_000, post_tokens: 20_000 } });
    q.finish();
  };
  const rec = recorder();
  const result = await provider(fake).run(turnParams({ preCompact: { message: "まとめて", contextWindow: 200_000, contextTokens: null, nudge: "続けて", doneMark: "済んだ" } }), rec.cb, signal());
  assert.deepEqual(rec.contexts, [20_000]);
  assert.ok(rec.events.some((e) => e.type === "compact"));
  assert.equal(result.context?.tokens, 20_000);
  assert.equal(fake.queries[0].options.hooks?.PreCompact?.length, 1);

  await provider(fake).run(turnParams(), recorder().cb, signal());
  assert.equal(fake.queries[1].options.hooks?.PreCompact, undefined);
});

test("自動圧縮の枠: 既定の枠は返答と自動の圧縮のあとに知らせ、作業の初めに読んだ枠は圧縮前指示の残りの見積もりにだけ使う。読んだモデルの上限を結果に入れ、読めなくても作業は続ける", async () => {
  const fake = fakeClaudeSdk();
  const undecided = { model: "claude-test", rawMaxTokens: 1_000_000, autoCompactThreshold: 967_000, isAutoCompactEnabled: true };
  fake.onQuery = (q) => {
    q.contextUsage = undecided;
    q.emit({ type: "system", subtype: "init", model: "claude-alias", permissionMode: "default" });
  };
  const rec = recorder();
  const running = provider(fake).run(turnParams({ preCompact: { message: "まとめて", contextWindow: null, contextTokens: 900_000, nudge: "続けて", doneMark: "済んだ" } }), rec.cb, signal());
  const q = await nextQuery(fake);
  // 上限が分からない作業でも、読んだ枠で残りがあると分かれば、圧縮を止めて指示を足す
  await until(() => q.contextUsageReads === 1);
  await settle();
  assert.deepEqual(await q.hook("PreCompact", { trigger: "auto" }), [{ decision: "block", reason: "圧縮前指示を済ませてから圧縮します" }]);
  assert.deepEqual(rec.measures, []);
  q.contextUsage = { ...undecided, autoWindowAhead: 400_000 };
  q.emit({ type: "assistant", message: { id: "a1", content: [{ type: "text", text: "はい" }] } });
  await until(() => rec.measures.length === 1);
  q.contextUsage = { ...undecided, rawMaxTokens: 300_000, autoCompactThreshold: 267_000 };
  q.emit({ type: "system", subtype: "compact_boundary", compact_metadata: { trigger: "auto", pre_tokens: 934_000, post_tokens: 20_000 } });
  await until(() => rec.measures.length === 2);
  assert.deepEqual(rec.measures, [
    { window: 400_000, threshold: 367_000, enabled: true },
    { window: 300_000, threshold: 267_000, enabled: true },
  ]);
  q.finish();
  assert.deepEqual((await running).context, { tokens: 20_000, window: 200_000 });

  // 既定の偽物は読めない（古い Claude Code と同じ）
  const plain = fakeClaudeSdk();
  const quiet = recorder();
  assert.equal((await provider(plain).run(turnParams(), quiet.cb, signal())).status, "completed");
  assert.deepEqual(quiet.measures, []);
});

test("文脈: turnContext があると UserPromptSubmit のフックが 1 回だけ additionalContext を返す", async () => {
  const fake = fakeClaudeSdk();
  const outputs: unknown[][] = [];
  fake.onQuery = async (q) => {
    outputs.push(await q.hook("UserPromptSubmit", { prompt: "やって" }));
    outputs.push(await q.hook("UserPromptSubmit", { prompt: "追加の指示" }));
    q.finish();
  };
  await provider(fake).run(turnParams({ turnContext: "親チャット: 設計" }), recorder().cb, signal());
  assert.deepEqual(outputs, [[{ hookSpecificOutput: { hookEventName: "UserPromptSubmit", additionalContext: "親チャット: 設計" } }], [{}]]);

  fake.onQuery = (q) => q.finish();
  await provider(fake).run(turnParams(), recorder().cb, signal());
  assert.equal(fake.queries[1].options.hooks?.UserPromptSubmit, undefined);
});

test("分岐: fork は forkSession を upToMessageId 付きで呼び、新しいセッションを返す", async () => {
  // 会話記録の置き場を空にする（切り出す元が見つからず、作業フォルダを付けて丸ごと写す道を通る）
  vi.stubEnv("CLAUDE_CONFIG_DIR", tempDir());
  const fake = fakeClaudeSdk();
  assert.equal(await provider(fake).fork("s-1", "m-9", "/w"), "forked-1");
  assert.deepEqual(fake.forks, [{ sessionId: "s-1", dir: "/w", upToMessageId: "m-9" }]);
});

test("/ のコマンド: 作業場所を読まない扱いなら一時フォルダで自分の設定だけを読み、読むなら作業場所ですべての設定を読んで、止める .mcp.json の MCP を設定で止める", async () => {
  const fake = fakeClaudeSdk();
  const claude = provider(fake);
  const db = { file: ".mcp.json", name: "db" };
  await claude.commands("/w", { workplace: false, stoppedMcps: [db] });
  await claude.commands("/w", { workplace: true, stoppedMcps: [] });
  await claude.commands("/w", { workplace: true, stoppedMcps: [db, { file: ".codex/config.toml", name: "x" }] });
  const places = fake.queries.map(({ options }) => ({ cwd: options.cwd, settingSources: options.settingSources, settings: options.settings }));
  assert.deepEqual(places, [
    { cwd: os.tmpdir(), settingSources: ["user"], settings: undefined },
    { cwd: "/w", settingSources: ["user", "project", "local"], settings: undefined },
    { cwd: "/w", settingSources: ["user", "project", "local"], settings: { disabledMcpjsonServers: ["db"] } },
  ]);
  assert.ok(fake.queries.every((q) => q.closed), "聞き終えたら閉じる");
  assert.ok(fake.queries.every((q) => q.options.env?.CLAUDE_CODE_DISABLE_AUTO_MEMORY === "1"));
});

test("1 回だけ聞く: 軽い = haiku・ふつう = sonnet を model に渡し、会話記録を残さず、終わったら閉じる", async () => {
  const fake = fakeClaudeSdk();
  const p = provider(fake);
  assert.deepEqual(await p.askDefault(), { model: "haiku", model_label: "Haiku", effort: "low" });
  assert.equal(await p.ask("質問", { model: "light" }), "ok");
  assert.equal(await p.ask("質問", { model: "standard" }), "ok");
  assert.equal(await p.ask("質問", { modelId: "opus", effort: "high" }), "ok");
  assert.equal(await p.ask("質問", { modelId: null, effort: null }), "ok");
  assert.deepEqual(
    fake.queries.map((q) => [q.options.model, q.options.effort]),
    [
      ["haiku", "low"],
      ["sonnet", "low"],
      ["opus", "high"],
      [undefined, undefined],
    ],
  );
  const [q] = fake.queries;
  assert.equal(q.received[0].message.content, "質問");
  assert.equal(q.options.persistSession, false);
  assert.equal(q.options.env?.CLAUDE_CODE_DISABLE_AUTO_MEMORY, "1");
  assert.equal(q.closed, true);
});

test("1 回だけ聞く: 答えないまま ASK_TIMEOUT_MS を過ぎたら、時間切れの文で失敗し、SDK に止める合図を送って閉じる", async () => {
  const fake = fakeClaudeSdk();
  // 答えを返さない Claude Code
  fake.onQuery = () => {};
  const clock = createFakeScheduler();
  const p = new ClaudeProvider({ sdk: fake.sdk, executable: "claude", timers: clock });
  const asked = p.ask("質問");
  await until(() => fake.queries.length === 1);
  clock.advance(ASK_TIMEOUT_MS);
  await assert.rejects(asked, /Claude Code が時間内に答えませんでした/);
  const [q] = fake.queries;
  assert.equal(q.options.abortController?.signal.aborted, true);
  assert.equal(q.closed, true);
});
