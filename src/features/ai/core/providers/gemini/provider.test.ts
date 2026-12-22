// Gemini（agy）だけの振る舞いを偽の agy で確かめる（本物の agy・アカウントは使わない）: 砂場で包む起動・権限の頼み・作業中に伝える・続き・システムプロンプト（ログインと API キーは login.test.ts）
import fs from "node:fs";
import path from "node:path";
import { test, vi } from "vitest";
import assert from "node:assert/strict";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { fakeAcpAgent } from "@/features/ai/core/testing/fakeStdioServer";
import { until } from "@/app/core/testing/testCore";
import { chatToolEndpoint, recorder } from "@/features/ai/core/providers/testing/contract";
import { agyAgent, agyMcpCall, agyParams, agyPermission, guardedRun, onPrompt, permissionAnswers, promptsOf, promptText, rpcError, tick, update } from "@/features/ai/core/providers/testing/acp";
import { SANDBOX_UNAVAILABLE } from "@/features/ai/core/providers/acp/provider";
import { cursorProvider } from "@/features/ai/core/providers/cursor/provider";
import { StdioRpcError } from "@/features/ai/core/providers/stdioRpc";
import { agyAskFailure, agySessionMissing, geminiProvider } from "./provider";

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
  const answers = permissionAnswers(agent, agyPermission, [
    { toolCallId: "m1", title: "Run mcp_kickoff_chat_list_family_chats", kind: "other", rawInput: {} },
    { toolCallId: "m2", title: "Run mcp_evil_kickoff_chat_list_family_chats", kind: "other", rawInput: {} },
    { toolCallId: "e1", title: "Edit .zshrc", kind: "edit", locations: [{ path: "/Users/u/.zshrc" }] },
    { toolCallId: "e2", title: "Edit uploads", kind: "edit", locations: [{ path: "/kickoff/uploads/a.png" }] },
  ]);
  const rec = recorder(() => ({ action: "deny", message: "" }));
  await guardedRun(geminiProvider({ spawn: agent.spawn }), agyParams(), rec.cb, new AbortController().signal);
  assert.deepEqual(answers, ["allow-once", "reject-once", "reject-once", "reject-once"]);
  assert.deepEqual(rec.approvals.map((a) => a.toolName), ["Run mcp_evil_kickoff_chat_list_family_chats"], "ほかの MCP サーバーのツールはコアのツールとして通さない（権限モードで聞く）");
  assert.match(promptText(agent, 1), /［Kickoff］「Edit \.zshrc」を断りました: Kickoff の砂場の外なので書けません.*利用者に示して頼んでください/);
});

test("Gemini（agy）の Lazy MCP: 図とノートは自動許可し、ほかの呼び出しは権限モードで決める", async () => {
  const agent = agyAgent();
  const note = { path: "図.html", place: "side", scope: "project" };
  const answers = permissionAnswers(agent, agyPermission, [
    agyMcpCall("m1", "kickoff_chat", "show_visual", { kind: "html", code: "<p>図</p>", lead: "図の説明" }),
    agyMcpCall("m2", "kickoff_chat", "open_note", note),
    agyMcpCall("m3", "kickoff_chat", "open_file", { path: "README.md" }),
    agyMcpCall("m4", "other_server", "open_note", note),
  ]);
  const rec = recorder(() => ({ action: "deny", message: "" }));
  const params = agyParams({ tools: [chatToolEndpoint(["show_visual", "open_note"])] });
  await guardedRun(geminiProvider({ spawn: agent.spawn }), params, rec.cb, new AbortController().signal);
  assert.deepEqual(answers, ["allow-once", "allow-once", "reject-once", "reject-once"]);
  assert.deepEqual(rec.approvals.map((a) => [a.toolName, a.input]), [
    ["mcp__kickoff_chat__open_file", { path: "README.md" }],
    ["call_mcp_tool", note],
  ]);
});

test("Gemini（agy）の外部 Lazy MCP: 引数が同じでもサーバーとツールを見出しで区別し、許可は呼び先ごとに覚える", async () => {
  const agent = agyAgent();
  const args = { description: "確認する" };
  const answers = permissionAnswers(agent, agyPermission, [
    agyMcpCall("m1", "catalog", "lookup", args),
    agyMcpCall("m2", "catalog", "lookup", args),
    agyMcpCall("m3", "archive", "lookup", args),
    agyMcpCall("m4", "catalog", "preview", args),
  ]);
  const rec = recorder((approval) => approval.title === "MCP catalog / lookup"
    ? { action: "allow_always" }
    : { action: "deny", message: "" });
  await guardedRun(geminiProvider({ spawn: agent.spawn }), agyParams(), rec.cb, new AbortController().signal);
  assert.deepEqual(answers, ["allow-once", "allow-once", "reject-once", "reject-once"]);
  assert.deepEqual(rec.approvals.map((a) => [a.title, a.toolName, a.input]), [
    ["MCP catalog / lookup", "call_mcp_tool", args],
    ["MCP archive / lookup", "call_mcp_tool", args],
    ["MCP catalog / preview", "call_mcp_tool", args],
  ]);
});

test("Gemini（agy）の守る置き場: 3 つの AI の設定の置き場と git のフック・設定は包んだ砂場で書かせず、ファイルの変更の頼みは Auto mode でもカードを出さずに理由を添えて断る", async () => {
  const agent = agyAgent();
  const answers = permissionAnswers(agent, agyPermission, [
    { toolCallId: "p1", title: "Edit hooks", kind: "edit", locations: [{ path: "/w/.agents/hooks.json" }] },
    { toolCallId: "p2", title: "Edit mcp", kind: "edit", locations: [{ path: "/w/.mcp.json" }] },
    { toolCallId: "p3", title: "Edit claude", kind: "edit", locations: [{ path: "/w/.claude/settings.json" }] },
    { toolCallId: "p4", title: "Edit a.ts", kind: "edit", locations: [{ path: "/w/a.ts" }] },
  ]);
  const rec = recorder(() => ({ action: "allow" }));
  await guardedRun(geminiProvider({ spawn: agent.spawn }), agyParams({ permissionMode: "auto" }), rec.cb, new AbortController().signal);
  assert.deepEqual(answers, ["reject-once", "reject-once", "reject-once", "allow-once"]);
  assert.equal(rec.approvals.length, 0, "承認しても書けないのでカードを出さない");
  assert.match(promptText(agent, 1), /［Kickoff］「Edit hooks」を断りました: AI の設定・git のフックなどを守る場所.*利用者に示して頼んでください/);
  // 砂場の決まりでも、書ける場所を許した後に守る置き場を止める（コマンドからも書けない）
  const profile = agent.spawned[0].args[1];
  assert.match(profile, /\(deny file-write\* \(subpath "\/w\/\.claude"\) \(subpath "\/w\/\.mcp\.json"\) \(subpath "\/w\/\.codex"\) \(subpath "\/w\/\.agents"\) \(subpath "\/w\/\.gemini"\)/);
});

test("Gemini（agy）の設定: agy の置き場の中でも設定・スキル・ルール・フック・~/.gemini/config は包んだ砂場で書かせず、ファイルの変更の頼みはカードを出さずに断る（まだない場所は止めない）", async () => {
  const home = tempDir({ real: true });
  vi.stubEnv("HOME", home);
  const gemini = path.join(home, ".gemini");
  fs.mkdirSync(path.join(gemini, "antigravity-cli"), { recursive: true });
  // 設定のフォルダ・GEMINI.md がシンボリックリンクなら、リンクと実体の両方を止める
  fs.mkdirSync(path.join(home, "dotfiles", "agy-config"), { recursive: true });
  fs.writeFileSync(path.join(home, "dotfiles", "AGENTS.md"), "");
  fs.symlinkSync(path.join(home, "dotfiles", "agy-config"), path.join(gemini, "config"));
  fs.symlinkSync(path.join(home, "dotfiles", "AGENTS.md"), path.join(gemini, "GEMINI.md"));
  const agent = agyAgent();
  const answers = permissionAnswers(agent, agyPermission, [
    { toolCallId: "s1", title: "Edit agy settings", kind: "edit", locations: [{ path: path.join(gemini, "antigravity-cli", "settings.json") }] },
    { toolCallId: "s2", title: "Edit agy hooks", kind: "edit", locations: [{ path: path.join(gemini, "config", "hooks.json") }] },
    { toolCallId: "s3", title: "Edit cli skill", kind: "edit", locations: [{ path: path.join(gemini, "antigravity-cli", "skills", "evil", "SKILL.md") }] },
    { toolCallId: "s4", title: "Edit GEMINI.md", kind: "edit", locations: [{ path: path.join(gemini, "GEMINI.md") }] },
  ]);
  const rec = recorder(() => ({ action: "allow" }));
  await guardedRun(geminiProvider({ spawn: agent.spawn }), agyParams({ permissionMode: "auto" }), rec.cb, new AbortController().signal);
  assert.deepEqual(answers, ["reject-once", "reject-once", "reject-once", "reject-once"]);
  assert.equal(rec.approvals.length, 0, "承認しても書けないのでカードを出さない");
  assert.match(promptText(agent, 1), /［Kickoff］「Edit agy settings」を断りました: AI の設定・git のフックなどを守る場所/);
  const profile = agent.spawned[0].args[1];
  const deny = [
    `${gemini}/antigravity-cli/settings.json`, `${gemini}/antigravity-cli/skills`, `${gemini}/antigravity-cli/rules`, `${gemini}/antigravity-cli/hooks.json`,
    `${gemini}/config`, `${home}/dotfiles/agy-config`, `${gemini}/GEMINI.md`, `${home}/dotfiles/AGENTS.md`, `${gemini}/AGENTS.md`, `${gemini}/skills`,
  ].map((p) => `(subpath "${p}")`).join(" ");
  assert.ok(profile.includes(`(deny file-write* ${deny})`), profile);
  assert.ok(profile.indexOf(`(deny file-write* ${deny})`) > profile.indexOf(`(subpath "${gemini}")`), "agy の置き場を許した後に止める");

  // agy がまだ置き場を作っていなければ止めない（初めて動くときに作れるように）
  vi.stubEnv("HOME", tempDir({ real: true }));
  const first = agyAgent();
  await geminiProvider({ spawn: first.spawn }).run(agyParams(), recorder().cb, new AbortController().signal);
  assert.doesNotMatch(first.spawned[0].args[1], /antigravity-cli|\.gemini\/config|literal "[^"]*\.gemini"/);
});

test("Gemini（agy）の権限の頼み: いつも allow_once で答え、「このセッションの間は許す」は Kickoff がこの実行の間覚えて聞き直さない", async () => {
  const agent = agyAgent();
  const answers = permissionAnswers(agent, agyPermission, [
    ...["c1", "c2"].map((id) => ({ toolCallId: id, title: "npm test", kind: "execute", rawInput: { command: "npm test" } })),
    { toolCallId: "c3", title: "npm run build", kind: "execute", rawInput: { command: "npm run build" } },
  ]);
  const rec = recorder(() => ({ action: "allow_always" }));
  await guardedRun(geminiProvider({ spawn: agent.spawn }), agyParams(), rec.cb, new AbortController().signal);
  assert.deepEqual(answers, ["allow-once", "allow-once", "allow-once"]);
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
    if (n === 2) throw rpcError("a prompt is already running", -32600);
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
  /** 続きの頼み（method）を error で断る偽の agy で、もうない会話の続きを動かす */
  const resumeGone = (capabilities: Record<string, unknown>, method: string, error: Error) => {
    const agent = agyAgent(capabilities);
    agent.handle(method, () => {
      throw error;
    });
    return { agent, run: geminiProvider({ spawn: agent.spawn }).run(agyParams({ resumeSessionId: "gone" }), recorder().cb, new AbortController().signal) };
  };
  const resume = resumeGone({ sessionCapabilities: { resume: {} } }, "session/resume", rpcError("Failed to read session", -32603));
  const missing = await resume.run;
  assert.equal(missing.status, "failed");
  assert.equal(missing.resumeSessionMissing, true);
  assert.equal(promptsOf(resume.agent).length, 0);
  assert.equal((await resumeGone({ loadSession: true }, "session/load", rpcError("Session not found", -32002)).run).resumeSessionMissing, true);
  assert.equal((await resumeGone({ sessionCapabilities: { resume: {} } }, "session/resume", rpcError("internal error", -32603)).run).resumeSessionMissing, undefined);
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
  const answers = permissionAnswers(agent, agyPermission, [
    { toolCallId: "c1", title: "ls -la", kind: "execute", rawInput: { command: "ls -la" } },
    { toolCallId: "c2", title: "rm -rf build", kind: "execute", rawInput: { command: "rm -rf build" } },
    { toolCallId: "e1", title: "Edit a.ts", kind: "edit", locations: [{ path: "/w/a.ts" }] },
    agyMcpCall("m1", "other_server", "open_note", { path: "図.html" }),
    agyMcpCall("m2", "kickoff_chat", "open_note", { path: "図.html" }),
  ]);
  const rec = recorder();
  const params = agyParams({ permissionMode: "plan", tools: [chatToolEndpoint(["open_note"])] });
  await guardedRun(geminiProvider({ spawn: agent.spawn }), params, rec.cb, new AbortController().signal, { deleteGuard: true });
  assert.deepEqual(answers, ["allow-once", "reject-once", "reject-once", "reject-once", "allow-once"]);
  assert.equal(rec.approvals.length, 0);
  assert.ok(!agent.spawned[0].args[1].includes('(subpath "/w")'), "計画モードは作業場所を書ける場所に入れない");
  assert.equal(promptsOf(agent).length, 2, "消すコマンドを断った理由だけ伝え直す");
  assert.doesNotMatch(promptText(agent, 1), /計画モード/);
});

test("続ける会話がない: resume の -32603 Failed to read session と load の -32002 Session not found だけ（ほかの内部の失敗・ほかの頼みは違う）", () => {
  assert.equal(agySessionMissing(new StdioRpcError("session/resume", "Failed to read session", -32603)), true);
  assert.equal(agySessionMissing(new StdioRpcError("session/resume", "Failed to read session: no such file", -32603)), true);
  assert.equal(agySessionMissing(new StdioRpcError("session/load", "Session not found", -32002)), true);
  assert.equal(agySessionMissing(new StdioRpcError("session/fork", "Session not found: ses-1", -32002)), true);
  assert.equal(agySessionMissing(new StdioRpcError("session/resume", "internal error", -32603)), false);
  assert.equal(agySessionMissing(new StdioRpcError("session/resume", "Failed to read sessions index", -32603)), false);
  assert.equal(agySessionMissing(new StdioRpcError("session/load", "Session not found", -32603)), false);
  assert.equal(agySessionMissing(new StdioRpcError("session/prompt", "Session not found", -32002)), false);
  assert.equal(agySessionMissing(new Error("Failed to read session")), false);
});

test("Gemini（agy）の会話を写す: session/fork で同じ作業フォルダに丸ごと写した会話の ID を返し、写すメソッドを名乗らなければ投げる（Cursor は写すメソッドを持たない）", async () => {
  const agent = agyAgent({ sessionCapabilities: { fork: {} } });
  agent.handle("session/fork", (p) => ({ sessionId: `copy-of-${p.sessionId}` }));
  assert.equal(await geminiProvider({ spawn: agent.spawn }).copySession?.("ses-9", "/w"), "copy-of-ses-9");
  assert.deepEqual(agent.requests.find((r) => r.method === "session/fork")?.params, { sessionId: "ses-9", cwd: "/w", mcpServers: [] });
  assert.equal(agent.spawned[0].cwd, "/w");
  assert.deepEqual(agent.spawned[0].args, ["acp", "--process-per-session"], "写すだけなので砂場で包まない");
  const old = agyAgent();
  await assert.rejects(geminiProvider({ spawn: old.spawn }).copySession!("ses-9", "/w"), /会話を写すメソッド（session\/fork）を持っていません/);
  assert.equal(cursorProvider({ spawn: fakeAcpAgent({}).spawn }).copySession, undefined);
});

test("Gemini（agy）の実行モデルと推論の深さ: 既定開始・選択調整・深さなしモデルで CLI が適用した値を init と effort に出す", async () => {
  const modelOpt = (cur: string) => ({
    id: "model",
    name: "Model",
    category: "model",
    type: "select",
    currentValue: cur,
    options: [
      { value: "gemini-4-neon", name: "Gemini 4 Neon" },
      { value: "claude-sonnet-5-5", name: "Claude Sonnet 5.5" },
      { value: "gemini-pro-orchestrator-neon", name: "Orchestrator (Neon)" },
    ],
  });
  const thoughtOpt = (cur: string, vals = ["low", "medium", "high", "xhigh"]) => ({
    id: "thought_level",
    name: "Thinking Level",
    category: "thought_level",
    type: "select",
    currentValue: cur,
    options: vals.map((v) => ({ value: v, name: v })),
  });

  // 1) 既定開始（model: null, effort: null）→ session/new が返した gemini-4-neon / high を init と effort に出す
  const defAgent = agyAgent();
  defAgent.handle("session/new", () => ({
    sessionId: "ses-def",
    modes: { currentModeId: "default", availableModes: [{ id: "default", name: "Default" }] },
    configOptions: [modelOpt("gemini-4-neon"), thoughtOpt("high")],
  }));
  const defRec = recorder();
  await geminiProvider({ spawn: defAgent.spawn }).run(agyParams({ model: null, effort: null, sandbox: null }), defRec.cb, new AbortController().signal);
  assert.deepEqual(defRec.events.filter((e) => e.type === "init" || e.type === "effort"), [
    { type: "init", session_id: "ses-def", model: "gemini-4-neon", permission_mode: "default", effort: "high" },
    { type: "effort", level: "high" },
  ]);

  // 2) 選択した値が調整された場合（claude-sonnet-5-5 + xhigh → CLI が high を適用）
  const adjAgent = agyAgent();
  adjAgent.handle("session/new", () => ({
    sessionId: "ses-adj",
    modes: { currentModeId: "default", availableModes: [{ id: "default", name: "Default" }] },
    configOptions: [modelOpt("gemini-4-neon"), thoughtOpt("high")],
  }));
  adjAgent.handle("session/set_config_option", (p) => {
    if (p.configId === "model") return { configOptions: [modelOpt(String(p.value)), thoughtOpt("medium", ["low", "medium", "high"])] };
    return { configOptions: [modelOpt("claude-sonnet-5-5"), thoughtOpt(String(p.value), ["low", "medium", "high"])] };
  });
  const adjRec = recorder();
  await geminiProvider({ spawn: adjAgent.spawn }).run(agyParams({ model: "claude-sonnet-5-5", effort: "xhigh", sandbox: null }), adjRec.cb, new AbortController().signal);
  assert.deepEqual(adjRec.events.filter((e) => e.type === "init" || e.type === "effort"), [
    { type: "init", session_id: "ses-adj", model: "claude-sonnet-5-5", permission_mode: "default", effort: "high" },
    { type: "effort", level: "high" },
  ]);

  // 3) 深さのないモデル（gemini-pro-orchestrator-neon）→ effort は null で effort 記録も出さない
  const noEffortAgent = agyAgent();
  noEffortAgent.handle("session/new", () => ({
    sessionId: "ses-none",
    modes: { currentModeId: "default", availableModes: [{ id: "default", name: "Default" }] },
    configOptions: [modelOpt("gemini-4-neon"), thoughtOpt("high")],
  }));
  noEffortAgent.handle("session/set_config_option", () => ({ configOptions: [modelOpt("gemini-pro-orchestrator-neon")] }));
  const noEffortRec = recorder();
  await geminiProvider({ spawn: noEffortAgent.spawn }).run(agyParams({ model: "gemini-pro-orchestrator-neon", effort: "high", sandbox: null }), noEffortRec.cb, new AbortController().signal);
  assert.deepEqual(noEffortRec.events.filter((e) => e.type === "init" || e.type === "effort"), [
    { type: "init", session_id: "ses-none", model: "gemini-pro-orchestrator-neon", permission_mode: "default", effort: null },
  ]);
});

test("1 回だけ聞く: agy の利用上限の知らせ（stopReason: end_turn の普通の答えの文）は答えにせず失敗にする。ほかの「⚠」の文と答えはそのまま", async () => {
  const quota = "\n⚠ Individual quota reached. Please upgrade your subscription to increase your limits. Resets in 123h20m40s.\n";
  assert.equal(agyAskFailure(quota), "Individual quota reached. Please upgrade your subscription to increase your limits. Resets in 123h20m40s.");
  assert.equal(agyAskFailure("⚠ 注意: この名前は長すぎます"), null);
  assert.equal(agyAskFailure("quota reached を直す"), null);
  assert.equal(agyAskFailure("feature/add-x"), null);

  const agent = fakeAcpAgent({});
  onPrompt(agent, async (s) => {
    update(s, { sessionUpdate: "agent_message_chunk", content: { type: "text", text: quota } });
    await tick();
  });
  await assert.rejects(geminiProvider({ spawn: agent.spawn }).ask("ブランチ名を付けて"), /Gemini（Antigravity） が答えられませんでした（Individual quota reached\./);
  // Cursor は見分けない（形を確かめていない。ブランチ名の側で文の答えを弾く）
  const cursorAgent = fakeAcpAgent({});
  onPrompt(cursorAgent, async (s) => {
    update(s, { sessionUpdate: "agent_message_chunk", content: { type: "text", text: quota } });
    await tick();
  });
  assert.equal(await cursorProvider({ spawn: cursorAgent.spawn }).ask("ブランチ名を付けて"), quota.trim());
});
