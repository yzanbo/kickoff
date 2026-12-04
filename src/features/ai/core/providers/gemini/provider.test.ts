// Gemini（agy）だけの振る舞いを偽の agy で確かめる（本物の agy・アカウントは使わない）: API キーの認証・砂場で包む起動・権限の頼み・作業中に伝える・続き・システムプロンプト
import { test } from "vitest";
import assert from "node:assert/strict";
import { fakeAcpAgent } from "@/features/ai/core/testing/fakeStdioServer";
import { until } from "@/app/core/testing/testCore";
import { recorder } from "@/features/ai/core/providers/testing/contract";
import { acpParams, agyAgent, agyParams, agyPermission, guardedRun, onPrompt, promptsOf, tick, update } from "@/features/ai/core/providers/testing/acp";
import { SANDBOX_UNAVAILABLE } from "@/features/ai/core/providers/acp/provider";
import { cursorProvider } from "@/features/ai/core/providers/cursor/provider";
import { StdioRpcError } from "@/features/ai/core/providers/stdioRpc";
import { GEMINI_NEEDS_API_KEY, agySessionMissing, geminiProvider } from "./provider";

test("Gemini（agy）: API キーでないなら起動せずに理由を返し、API キーなら GEMINI_API_KEY と gemini-api-key で認証する", async () => {
  const agent = fakeAcpAgent({}, [{ id: "oauth-personal", name: "Google" }, { id: "gemini-api-key", name: "Gemini API key" }]);
  const provider = geminiProvider({ spawn: agent.spawn, env: { GOOGLE_API_KEY: "leak" } });
  const refused = await provider.run(acpParams(), recorder().cb, new AbortController().signal);
  assert.deepEqual(refused, { status: "failed", sessionId: null, error: GEMINI_NEEDS_API_KEY });
  assert.equal(agent.spawned.length, 0);

  const result = await provider.run(acpParams({ auth: { mode: "api_key", apiKey: "AIza-1" } }), recorder().cb, new AbortController().signal);
  assert.equal(result.status, "completed");
  assert.equal(agent.spawned[0].env.GEMINI_API_KEY, "AIza-1");
  assert.equal(agent.spawned[0].env.GOOGLE_API_KEY, undefined);
  assert.deepEqual(await agent.waitFor("authenticate"), { methodId: "gemini-api-key" });
});

test("Gemini（agy）の起動: --process-per-session で、砂場の一覧があれば sandbox-exec の決まりで包む（砂場なし・一覧なしは包まない。起こせなければ動かさない）", async () => {
  const wrapped = agyAgent();
  await geminiProvider({ spawn: wrapped.spawn }).run(agyParams(), recorder().cb, new AbortController().signal);
  const [flag, profile, executable, ...rest] = wrapped.spawned[0].args;
  assert.deepEqual([flag, executable, rest], ["-p", "agy", ["acp", "--process-per-session"]]);
  assert.match(profile, /^\(version 1\)\n\(allow default\)\n\(deny file-write\*\)\n/);
  assert.match(profile, /\(allow file-write\* \(subpath "\/w"\) \(subpath "\/notes"\) \(subpath "\/private\/tmp"\) \(subpath "\/private\/var\/folders"\) \(subpath "\/dev"\) \(subpath "[^"]*\.gemini"\)/);
  assert.match(profile, /\(deny file-write\* \(subpath "\/kickoff\/uploads"\)\)/);
  assert.match(profile, /\(deny file-read\* file-write\* \(subpath "\/secret"\)\)/);

  const off = agyAgent();
  await geminiProvider({ spawn: off.spawn }).run(agyParams({ sandboxOff: true }), recorder().cb, new AbortController().signal);
  assert.deepEqual(off.spawned[0].args, ["acp", "--process-per-session"]);
  const none = agyAgent();
  await geminiProvider({ spawn: none.spawn }).run(agyParams({ sandbox: null }), recorder().cb, new AbortController().signal);
  assert.deepEqual(none.spawned[0].args, ["acp", "--process-per-session"]);

  const unavailable = agyAgent();
  const failed = await geminiProvider({ spawn: unavailable.spawn, sandboxExec: null }).run(agyParams(), recorder().cb, new AbortController().signal);
  assert.deepEqual(failed, { status: "failed", sessionId: null, error: SANDBOX_UNAVAILABLE });
  assert.equal(unavailable.spawned.length, 0, "砂場なしでは起動しない");

  const cursor = fakeAcpAgent({});
  await cursorProvider({ spawn: cursor.spawn }).run(agyParams(), recorder().cb, new AbortController().signal);
  assert.deepEqual(cursor.spawned[0].args, ["acp"], "Cursor は包まない");
});

test("Gemini（agy）の権限の頼み: Kickoff の MCP（Run mcp_<サーバー>_<ツール>）の聞かずに使わせるツールは通し、包んだ砂場の外への書き込みはカードを出さずに理由を添えて断る", async () => {
  const agent = agyAgent();
  const answers: any[] = [];
  onPrompt(agent, async (s, n) => {
    if (n > 0) return;
    answers.push(await agyPermission(s, { toolCallId: "m1", title: "Run mcp_kickoff_chat_list_family_chats", kind: "other", rawInput: {} }));
    answers.push(await agyPermission(s, { toolCallId: "m2", title: "Run mcp_evil_kickoff_chat_list_family_chats", kind: "other", rawInput: {} }));
    answers.push(await agyPermission(s, { toolCallId: "e1", title: "Edit .zshrc", kind: "edit", locations: [{ path: "/Users/u/.zshrc" }] }));
    answers.push(await agyPermission(s, { toolCallId: "e2", title: "Edit uploads", kind: "edit", locations: [{ path: "/kickoff/uploads/a.png" }] }));
  });
  const rec = recorder(() => ({ action: "deny", message: "" }));
  await guardedRun(geminiProvider({ spawn: agent.spawn }), agyParams(), rec.cb, new AbortController().signal);
  assert.deepEqual(answers.map((a) => a.outcome.optionId), ["allow-once", "reject-once", "reject-once", "reject-once"]);
  assert.deepEqual(rec.approvals.map((a) => a.toolName), ["Run mcp_evil_kickoff_chat_list_family_chats"], "ほかの MCP サーバーのツールはコアのツールとして通さない（権限モードで聞く）");
  const prompts = agent.requests.filter((r) => r.method === "session/prompt");
  assert.match(prompts[1].params.prompt.map((b: any) => b.text).join("\n"), /［Kickoff］「Edit \.zshrc」を断りました: Kickoff の砂場の外なので書けません.*利用者に示して頼んでください/);
});

test("Gemini（agy）の権限の頼み: いつも allow_once で答え、「このセッションの間は許す」は Kickoff がこの実行の間覚えて聞き直さない", async () => {
  const agent = agyAgent();
  const answers: any[] = [];
  onPrompt(agent, async (s) => {
    for (const id of ["c1", "c2"]) answers.push(await agyPermission(s, { toolCallId: id, title: "npm test", kind: "execute", rawInput: { command: "npm test" } }));
    answers.push(await agyPermission(s, { toolCallId: "c3", title: "npm run build", kind: "execute", rawInput: { command: "npm run build" } }));
  });
  const rec = recorder(() => ({ action: "allow_always" }));
  await guardedRun(geminiProvider({ spawn: agent.spawn }), agyParams(), rec.cb, new AbortController().signal);
  assert.deepEqual(answers.map((a) => a.outcome.optionId), ["allow-once", "allow-once", "allow-once"]);
  assert.deepEqual(rec.approvals.map((a) => a.input.command), ["npm test", "npm run build"], "覚えたコマンドだけ聞き直さない");
});

test("Gemini（agy）の作業中に伝える: 預からずにすぐ次の指示として送り、区切られた 1 つ目の end_turn では終えず、2 つ目の答えまでを 1 つの作業にする", async () => {
  const agent = agyAgent();
  const rec = recorder();
  let firstEnded = false;
  onPrompt(agent, async (s, n) => {
    if (n === 0) {
      update(s, { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "調べています" } });
      await until(() => rec.control() !== null);
      assert.equal(rec.control()!.tell("これも"), true);
      // agy は作業中に次の指示を受けると、いまの指示を end_turn で区切ってから次の指示に答える
      await until(() => promptsOf(agent).length === 2);
      firstEnded = true;
      return "end_turn";
    }
    await until(() => firstEnded);
    await tick();
    update(s, { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "FIRST SECOND" } });
    await tick();
  });
  const result = await guardedRun(geminiProvider({ spawn: agent.spawn }), agyParams(), rec.cb, new AbortController().signal);
  assert.equal(result.status, "completed");
  assert.equal(result.result, "FIRST SECOND");
  assert.deepEqual(promptsOf(agent)[1].params.prompt, [{ type: "text", text: "これも" }]);
  assert.deepEqual(
    rec.events.filter((e) => e.type === "text").map((e) => e.text),
    ["調べています", "FIRST SECOND"],
    "区切られた指示の返答は、次の返答とつなげずに記録に出す",
  );
  assert.equal(rec.control(), null);
});

test("Gemini（agy）の作業中に伝える: 次の指示を受けなかったら預かりに戻し、いまの指示が終わってから送る", async () => {
  const agent = agyAgent();
  const rec = recorder();
  agent.handle("session/prompt", async (p) => {
    const n = promptsOf(agent).length;
    if (n === 1) {
      await until(() => rec.control() !== null);
      rec.control()!.tell("これも");
      // 2 つ目の指示が断られて、預かりに戻るまで待つ
      await until(() => promptsOf(agent).length === 2);
      await tick();
      await tick();
      return { stopReason: "end_turn" };
    }
    if (n === 2) throw Object.assign(new Error("a prompt is already running"), { code: -32600 });
    return { stopReason: "end_turn", echo: p.prompt };
  });
  const result = await guardedRun(geminiProvider({ spawn: agent.spawn }), agyParams(), rec.cb, new AbortController().signal);
  assert.equal(result.status, "completed");
  const prompts = promptsOf(agent);
  assert.equal(prompts.length, 3);
  assert.deepEqual(prompts[2].params.prompt, [{ type: "text", text: "これも" }]);
  assert.ok(!rec.events.some((e) => e.type === "notice"), "届けられたので知らせない");
});

test("Gemini（agy）の続き: 会話がもうない（resume の -32603 Failed to read session・load の -32002 Session not found）なら resumeSessionMissing を付ける", async () => {
  const resume = agyAgent({ sessionCapabilities: { resume: {} } });
  resume.handle("session/resume", () => {
    throw Object.assign(new Error("Failed to read session"), { code: -32603 });
  });
  const missing = await geminiProvider({ spawn: resume.spawn }).run(agyParams({ resumeSessionId: "gone" }), recorder().cb, new AbortController().signal);
  assert.equal(missing.status, "failed");
  assert.equal(missing.resumeSessionMissing, true);
  assert.equal(promptsOf(resume).length, 0);

  const load = agyAgent({ loadSession: true });
  load.handle("session/load", () => {
    throw Object.assign(new Error("Session not found"), { code: -32002 });
  });
  assert.equal((await geminiProvider({ spawn: load.spawn }).run(agyParams({ resumeSessionId: "gone" }), recorder().cb, new AbortController().signal)).resumeSessionMissing, true);

  const other = agyAgent({ sessionCapabilities: { resume: {} } });
  other.handle("session/resume", () => {
    throw Object.assign(new Error("internal error"), { code: -32603 });
  });
  assert.equal((await geminiProvider({ spawn: other.spawn }).run(agyParams({ resumeSessionId: "gone" }), recorder().cb, new AbortController().signal)).resumeSessionMissing, undefined);
});

test("Gemini（agy）の指示に添える文: 標準の systemPrompt でなく _meta.antigravity.systemPrompt.append で、新しい会話にも続きにも渡す（指示の頭には添えない）", async () => {
  const fresh = agyAgent();
  await geminiProvider({ spawn: fresh.spawn }).run(agyParams(), recorder().cb, new AbortController().signal);
  const created = await fresh.waitFor("session/new");
  assert.deepEqual(created._meta, { antigravity: { systemPrompt: { append: "Kickoff の文脈" } } });
  assert.equal(created.systemPrompt, undefined);
  assert.deepEqual((await fresh.waitFor("session/prompt")).prompt, [{ type: "text", text: "やって" }]);

  const resumed = agyAgent({ sessionCapabilities: { resume: {} } });
  await geminiProvider({ spawn: resumed.spawn }).run(agyParams({ resumeSessionId: "old" }), recorder().cb, new AbortController().signal);
  assert.deepEqual((await resumed.waitFor("session/resume"))._meta, { antigravity: { systemPrompt: { append: "Kickoff の文脈" } } });
});

test("Gemini（agy）の計画モード: 包んだ砂場が作業場所に書かせないので、断る守りのほかのコマンドは通し、ファイルの変更は断る（理由は伝え直さない）", async () => {
  const agent = agyAgent();
  const answers: any[] = [];
  onPrompt(agent, async (s, n) => {
    if (n > 0) return;
    answers.push(await agyPermission(s, { toolCallId: "c1", title: "ls -la", kind: "execute", rawInput: { command: "ls -la" } }));
    answers.push(await agyPermission(s, { toolCallId: "c2", title: "rm -rf build", kind: "execute", rawInput: { command: "rm -rf build" } }));
    answers.push(await agyPermission(s, { toolCallId: "e1", title: "Edit a.ts", kind: "edit", locations: [{ path: "/w/a.ts" }] }));
  });
  const rec = recorder();
  await guardedRun(geminiProvider({ spawn: agent.spawn }), agyParams({ permissionMode: "plan" }), rec.cb, new AbortController().signal, { deleteGuard: true });
  assert.deepEqual(answers.map((a) => a.outcome.optionId), ["allow-once", "reject-once", "reject-once"]);
  assert.equal(rec.approvals.length, 0);
  assert.ok(!agent.spawned[0].args[1].includes('(subpath "/w")'), "計画モードは作業場所を書ける場所に入れない");
  const prompts = agent.requests.filter((r) => r.method === "session/prompt");
  assert.equal(prompts.length, 2, "消すコマンドを断った理由だけ伝え直す");
  assert.doesNotMatch(prompts[1].params.prompt.map((b: any) => b.text).join("\n"), /計画モード/);
});

test("続ける会話がない: resume の -32603 Failed to read session と load の -32002 Session not found だけ（ほかの内部の失敗・ほかの頼みは違う）", () => {
  assert.equal(agySessionMissing(new StdioRpcError("session/resume", "Failed to read session", -32603)), true);
  assert.equal(agySessionMissing(new StdioRpcError("session/resume", "Failed to read session: no such file", -32603)), true);
  assert.equal(agySessionMissing(new StdioRpcError("session/load", "Session not found", -32002)), true);
  assert.equal(agySessionMissing(new StdioRpcError("session/resume", "internal error", -32603)), false);
  assert.equal(agySessionMissing(new StdioRpcError("session/resume", "Failed to read sessions index", -32603)), false);
  assert.equal(agySessionMissing(new StdioRpcError("session/load", "Session not found", -32603)), false);
  assert.equal(agySessionMissing(new StdioRpcError("session/prompt", "Session not found", -32002)), false);
  assert.equal(agySessionMissing(new Error("Failed to read session")), false);
});
