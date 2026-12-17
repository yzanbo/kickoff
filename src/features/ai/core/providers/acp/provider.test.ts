// ACP の共通のプロバイダー（Cursor・Gemini）を偽の ACP のエージェントで確かめる（本物の agent・agy・アカウントは使わない。Gemini だけの振る舞いは gemini/provider.test.ts）
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import assert from "node:assert/strict";
import type { ApprovalReply } from "@shared/ai/approvals";
import { fakeAcpAgent, type FakeAcpAgent } from "@/features/ai/core/testing/fakeStdioServer";
import { collectAgentVisuals, until } from "@/app/core/testing/testCore";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { chatToolEndpoint, recorder } from "@/features/ai/core/providers/testing/contract";
import { acpParams as params, agyMcpCall, guardedRun, onPrompt, permissionAnswers, promptsOf, tick, update } from "@/features/ai/core/providers/testing/acp";
import { cursorProvider } from "@/features/ai/core/providers/cursor/provider";
import { geminiProvider } from "@/features/ai/core/providers/gemini/provider";

const permission = (s: FakeAcpAgent, toolCall: Record<string, unknown>) =>
  s.request("session/request_permission", {
    sessionId: "ses-1",
    toolCall,
    options: [
      { optionId: "allow-once", name: "Allow", kind: "allow_once" },
      { optionId: "allow-always", name: "Always", kind: "allow_always" },
      { optionId: "reject-once", name: "Reject", kind: "reject_once" },
    ],
  });

test("実行: JSON-RPC 2.0 で初期化して新しいセッションを作り、返答とコマンドを Claude Code と同じ形の記録にする（毎回聞くモードにし、http の MCP とシステムプロンプトは受けるときだけ渡す）", async () => {
  const agent = fakeAcpAgent({ mcpCapabilities: { http: true }, sessionCapabilities: { systemPrompt: {} } }, [{ id: "cursor_login", name: "Cursor" }]);
  onPrompt(agent, async (s) => {
    update(s, { sessionUpdate: "agent_thought_chunk", content: { type: "text", text: "考え中" } });
    update(s, { sessionUpdate: "tool_call", toolCallId: "t1", title: "ls", kind: "execute", status: "pending", rawInput: { command: ["ls", "-a"] } });
    update(s, { sessionUpdate: "tool_call_update", toolCallId: "t1", status: "completed", content: [{ type: "content", content: { type: "text", text: "a.ts" } }] });
    update(s, { sessionUpdate: "tool_call", toolCallId: "t2", title: "Edit a.ts", kind: "edit", status: "pending" });
    update(s, { sessionUpdate: "tool_call_update", toolCallId: "t2", status: "completed", content: [{ type: "diff", path: "/w/a.ts", oldText: "x", newText: "y" }] });
    update(s, { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "でき" } });
    update(s, { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "ました" } });
    update(s, { sessionUpdate: "usage_update", used: 30, size: 200, cost: { amount: 0.01, currency: "USD" } });
    await tick();
  });
  const rec = recorder();
  const result = await cursorProvider({ spawn: agent.spawn, env: { PATH: "/bin", CURSOR_API_KEY: "leak" } }).run(params(), rec.cb, new AbortController().signal);

  assert.deepEqual(result, { status: "completed", sessionId: "ses-1", result: "できました", context: { tokens: 30, window: 200 }, costUsd: 0.01 });
  assert.ok(agent.lines.every((l) => l.jsonrpc === "2.0"));
  assert.deepEqual(agent.spawned[0].args, ["acp"]);
  assert.equal(agent.spawned[0].env.CURSOR_API_KEY, undefined, "サブスクでは手元の鍵の環境変数を外す");
  assert.deepEqual(await agent.waitFor("authenticate"), { methodId: "cursor_login" });
  const created = await agent.waitFor("session/new");
  assert.deepEqual(created.mcpServers, [{ type: "http", name: "kickoff_chat", url: "http://127.0.0.1:9/mcp/kickoff_chat", headers: [{ name: "Authorization", value: "Bearer secret-key" }] }]);
  assert.deepEqual(created.systemPrompt, { mode: "append", content: [{ type: "text", text: "Kickoff の文脈" }] });
  assert.deepEqual(await agent.waitFor("session/set_mode"), { sessionId: "ses-1", modeId: "default" });
  assert.deepEqual((await agent.waitFor("session/prompt")).prompt, [{ type: "text", text: "やって" }], "システムプロンプトを受けるなら指示に混ぜない");
  assert.deepEqual(
    rec.events.map((e) => [e.type, e.name ?? e.text ?? e.content]),
    [
      ["init", undefined],
      ["thinking", "考え中"],
      ["tool_use", "Bash"],
      ["tool_result", "a.ts"],
      ["tool_use", "Edit"],
      ["tool_result", ""],
      ["text", "できました"],
    ],
  );
  assert.deepEqual(rec.events[2].input, { command: "ls -a" });
  assert.deepEqual(rec.events[4].input, { file_path: "/w/a.ts", old_string: "x", new_string: "y" });
  assert.deepEqual(rec.streamed, ["でき", "ました"]);
});

test("初期化の答えで分ける: http の MCP を受けないなら AI の操作ツールを渡さず、システムプロンプトを受けないなら新しいセッションの最初の指示の頭に添える", async () => {
  const agent = fakeAcpAgent({});
  await guardedRun(cursorProvider({ spawn: agent.spawn }), params({ turnContext: "子チャットです" }), recorder().cb, new AbortController().signal);
  const created = await agent.waitFor("session/new");
  assert.deepEqual(created.mcpServers, []);
  assert.equal(created.systemPrompt, undefined);
  const prompt = (await agent.waitFor("session/prompt")).prompt.map((b: any) => b.text);
  assert.deepEqual(prompt, ["<kickoff_context>\nKickoff の文脈\n</kickoff_context>\n\n", "子チャットです\n\n", "やって"]);
});

test("続き: session/resume があればそれ、なければ session/load（流し直す会話は記録にしない）、どちらもなければ新しい会話とお知らせ", async () => {
  const resumeAgent = fakeAcpAgent({ sessionCapabilities: { resume: {} }, loadSession: true });
  await guardedRun(cursorProvider({ spawn: resumeAgent.spawn }), params({ resumeSessionId: "old" }), recorder().cb, new AbortController().signal);
  assert.equal((await resumeAgent.waitFor("session/resume")).sessionId, "old");
  assert.ok(!resumeAgent.requests.some((r) => r.method === "session/load"));
  assert.equal((await resumeAgent.waitFor("session/prompt")).prompt.length, 1, "続きではシステムプロンプトを添えない");

  const loadAgent = fakeAcpAgent({ loadSession: true });
  loadAgent.handle("session/load", async (p, s) => {
    update(s, { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "前の返答" } }, "old");
    await tick();
    return { sessionId: p.sessionId };
  });
  const rec = recorder();
  const result = await guardedRun(cursorProvider({ spawn: loadAgent.spawn }), params({ resumeSessionId: "old" }), rec.cb, new AbortController().signal);
  assert.equal(result.sessionId, "old");
  assert.ok(!rec.events.some((e) => e.type === "text"), "流し直した会話は記録にしない");

  const none = fakeAcpAgent({});
  const rec2 = recorder();
  const fresh = await guardedRun(cursorProvider({ spawn: none.spawn }), params({ resumeSessionId: "old" }), rec2.cb, new AbortController().signal);
  assert.equal(fresh.sessionId, "ses-1");
  assert.ok(rec2.events.some((e) => e.type === "notice" && e.message.includes("新しい会話")));
});

test("権限の頼み: 消すコマンドは守りで断り、理由を次の指示で伝える。毎回確認のファイルの変更はカードで聞き、読むのは聞かずに通す", async () => {
  const agent = fakeAcpAgent({});
  const answers = permissionAnswers(agent, permission, [
    { toolCallId: "c1", title: "rm -rf build", kind: "execute", rawInput: { command: "rm -rf build" } },
    { toolCallId: "e1", title: "Edit a.ts", kind: "edit", locations: [{ path: "/w/a.ts" }], content: [{ type: "diff", path: "/w/a.ts", oldText: "a", newText: "b" }] },
    { toolCallId: "r1", title: "Read a.ts", kind: "read", locations: [{ path: "/w/a.ts" }] },
  ]);
  const rec = recorder((req) => (req.toolName === "Edit" ? { action: "allow_always" } : { action: "deny", message: "" }));
  const result = await guardedRun(cursorProvider({ spawn: agent.spawn }), params(), rec.cb, new AbortController().signal, { deleteGuard: true });
  assert.equal(result.status, "completed");
  assert.deepEqual(answers, ["reject-once", "allow-always", "allow-once"]);
  assert.deepEqual(rec.approvals.map((a) => a.toolName), ["Edit"], "守りが断るコマンド・読むのはカードを出さない");
  const prompts = promptsOf(agent);
  assert.equal(prompts.length, 2);
  assert.match(prompts[1].params.prompt[0].text, /［Kickoff］「rm -rf build」を断りました: .*kickoff-trash/);
});

test("断ったあとに CLI が止めた、一緒に頼んだツール（中身のない failed）は「実行されませんでした」と出す。断ったツールは CLI の文のまま、次の指示の中身のない failed は「失敗しました」", async () => {
  const agent = fakeAcpAgent({});
  onPrompt(agent, async (s, n) => {
    if (n === 0) {
      update(s, { sessionUpdate: "tool_call", toolCallId: "c1", title: "rm -rf build", kind: "execute", status: "pending", rawInput: { command: "rm -rf build" } });
      update(s, { sessionUpdate: "tool_call", toolCallId: "c2", title: "ls", kind: "execute", status: "pending", rawInput: { command: "ls" } });
      await permission(s, { toolCallId: "c1", title: "rm -rf build", kind: "execute", rawInput: { command: "rm -rf build" } });
      update(s, { sessionUpdate: "tool_call_update", toolCallId: "c1", status: "failed", content: [{ type: "content", content: { type: "text", text: "user denied permission" } }] });
      update(s, { sessionUpdate: "tool_call_update", toolCallId: "c2", status: "failed" });
    } else {
      update(s, { sessionUpdate: "tool_call", toolCallId: "c3", title: "false", kind: "execute", status: "pending", rawInput: { command: "false" } });
      update(s, { sessionUpdate: "tool_call_update", toolCallId: "c3", status: "failed" });
    }
    await tick();
  });
  const rec = recorder();
  await guardedRun(cursorProvider({ spawn: agent.spawn }), params(), rec.cb, new AbortController().signal, { deleteGuard: true });
  const results = Object.fromEntries(rec.events.filter((e) => e.type === "tool_result").map((e) => [e.tool_use_id, [e.content, e.is_error]]));
  assert.deepEqual(results, {
    c1: ["user denied permission", true],
    c2: ["実行されませんでした（一緒に頼んだツールが断られたため）", true],
    c3: ["失敗しました", true],
  });
});

test("権限モード: Auto mode は通し、計画モードは plan のモードにして変更を断る（理由は伝え直さない）。コアの MCP サーバーの聞かずに使わせるツールは通す", async () => {
  const auto = fakeAcpAgent({});
  const autoAnswers = permissionAnswers(auto, permission, [{ toolCallId: "c1", title: "npm test", kind: "execute", rawInput: { command: "npm test" } }]);
  const autoRec = recorder(() => ({ action: "deny", message: "" }));
  await guardedRun(cursorProvider({ spawn: auto.spawn }), params({ permissionMode: "auto" }), autoRec.cb, new AbortController().signal);
  assert.deepEqual(autoAnswers, ["allow-once"]);
  assert.equal(autoRec.approvals.length, 0);
  assert.equal((await auto.waitFor("session/set_mode")).modeId, "default", "Auto mode でもエージェントは毎回聞くモード");

  const plan = fakeAcpAgent({});
  const planAnswers = permissionAnswers(plan, permission, [
    { toolCallId: "e1", title: "Edit", kind: "edit", locations: [{ path: "/w/a.ts" }] },
    { toolCallId: "m1", title: "mcp__kickoff_chat__list_family_chats", kind: "other", rawInput: {} },
  ]);
  await guardedRun(cursorProvider({ spawn: plan.spawn }), params({ permissionMode: "plan" }), recorder().cb, new AbortController().signal);
  assert.equal((await plan.waitFor("session/set_mode")).modeId, "plan");
  assert.deepEqual(planAnswers, ["reject-once", "allow-once"]);
  assert.equal(promptsOf(plan).length, 1);
});

test("作業中に伝える: ACP に発言を足すメソッドはないので預かり、いまの指示が終わったら同じ実行の中で次の指示として送る", async () => {
  const agent = fakeAcpAgent({});
  const rec = recorder();
  onPrompt(agent, async (s, n) => {
    if (n === 0) {
      await until(() => rec.control() !== null);
      assert.equal(rec.control()!.tell("これも"), true);
    } else update(s, { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "了解" } });
    await tick();
  });
  const result = await guardedRun(cursorProvider({ spawn: agent.spawn }), params(), rec.cb, new AbortController().signal);
  const prompts = promptsOf(agent);
  assert.deepEqual(prompts[1].params.prompt, [{ type: "text", text: "これも" }]);
  assert.equal(result.result, "了解");
  assert.equal(rec.control(), null, "終わったら作業中の操作を外す");
});

test("添えた画像: 初期化の答えで promptCapabilities.image を受けるなら指示の後ろに image の塊（base64）で渡し、受けないなら渡さない（パスは指示の文のまま）", async () => {
  const image = path.join(tempDir(), "shot.png");
  fs.writeFileSync(image, Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  const images = [{ path: image, mimeType: "image/png" }, { path: path.join(path.dirname(image), "gone.png"), mimeType: "image/png" }];
  const takes = fakeAcpAgent({ promptCapabilities: { image: true } });
  await cursorProvider({ spawn: takes.spawn }).run(params({ prompt: `見て ${image}`, images }), recorder().cb, new AbortController().signal);
  assert.deepEqual((await takes.waitFor("session/prompt")).prompt.slice(-2), [
    { type: "text", text: `見て ${image}` },
    { type: "image", data: Buffer.from([0x89, 0x50, 0x4e, 0x47]).toString("base64"), mimeType: "image/png" },
  ]);
  const plain = fakeAcpAgent({});
  await cursorProvider({ spawn: plain.spawn }).run(params({ prompt: `見て ${image}`, images }), recorder().cb, new AbortController().signal);
  assert.ok(!(await plain.waitFor("session/prompt")).prompt.some((b: { type: string }) => b.type === "image"));
});

test("止める: session/cancel を送り、cancelled で終わる。答えを待っている権限の頼みは cancelled で返す", async () => {
  const agent = fakeAcpAgent({});
  const ctrl = new AbortController();
  let answer: any;
  agent.handle("session/prompt", async (_p, s) => {
    const pending = permission(s, { toolCallId: "c1", title: "npm test", kind: "execute", rawInput: { command: "npm test" } });
    await agent.waitFor("session/cancel");
    answer = await pending;
    return { stopReason: "cancelled" };
  });
  const rec = recorder(() => new Promise<ApprovalReply>(() => {}) as unknown as ApprovalReply);
  rec.cb.requestApproval = (_req, signal) => new Promise((_, reject) => signal.addEventListener("abort", () => reject(new Error("止めた"))));
  const running = guardedRun(cursorProvider({ spawn: agent.spawn }), params(), rec.cb, ctrl.signal);
  await until(() => promptsOf(agent).length > 0);
  await tick();
  ctrl.abort();
  const result = await running;
  assert.equal(result.status, "cancelled");
  assert.deepEqual(answer, { outcome: { outcome: "cancelled" } });
});

test("起動の途中（initialize の答えを待つ間）に止めると、指示を送らずに中断で返す", async () => {
  const agent = fakeAcpAgent({});
  const ctrl = new AbortController();
  agent.handle("initialize", () => {
    ctrl.abort();
    return { protocolVersion: 1, agentCapabilities: {}, authMethods: [] };
  });
  const result = await guardedRun(cursorProvider({ spawn: agent.spawn }), params(), recorder().cb, ctrl.signal);
  assert.equal(result.status, "cancelled");
  assert.equal(promptsOf(agent).length, 0);
});

test("起動の途中の失敗（認証で断られたなど）は、その理由を返す（こちらが止めた知らせで隠さない）", async () => {
  const agent = fakeAcpAgent({}, [{ id: "cursor_login", name: "Cursor" }]);
  agent.handle("authenticate", () => Promise.reject(new Error("invalid api key")));
  const result = await cursorProvider({ spawn: agent.spawn }).run(params(), recorder().cb, new AbortController().signal);
  assert.equal(result.status, "failed");
  assert.equal(result.error, "invalid api key");
  assert.equal(agent.killed, 1);
  assert.ok(!agent.requests.some((r) => r.method === "session/new"));
});

test("Cursor の API キー: CURSOR_API_KEY で渡し（引数には載せない）、Cursor の質問（cursor/ask_question）は質問カードに写して選んだ ID を返す", async () => {
  const agent = fakeAcpAgent({}, [{ id: "cursor_login", name: "Cursor" }]);
  let reply: any;
  onPrompt(agent, async (s) => {
    reply = await s.request("cursor/ask_question", { toolCallId: "q", title: "確認", questions: [{ id: "q1", prompt: "どちら？", options: [{ id: "a", label: "A 案" }, { id: "b", label: "B 案" }] }] });
  });
  const rec = recorder(() => ({ action: "answer", answers: { "どちら？": "B 案" } }) as ApprovalReply);
  await guardedRun(cursorProvider({ spawn: agent.spawn }), params({ auth: { mode: "api_key", apiKey: "crsr-1" } }), rec.cb, new AbortController().signal);
  assert.equal(agent.spawned[0].env.CURSOR_API_KEY, "crsr-1");
  assert.ok(!agent.spawned[0].args.includes("crsr-1"));
  assert.equal(rec.approvals[0].kind, "question");
  assert.deepEqual(reply, { outcome: { outcome: "answered", answers: [{ questionId: "q1", selectedOptionIds: ["b"] }] } });
});

test("1 回だけ聞く: 一時のセッションで聞いて返答の文を返し、権限の頼みは断り、消すメソッドがあればセッションを消す（Gemini は設定の API キーで）", async () => {
  const agent = fakeAcpAgent({ sessionCapabilities: { delete: {} } }, [{ id: "gemini-api-key", name: "Gemini API key" }]);
  let answer: any;
  onPrompt(agent, async (s) => {
    answer = await permission(s, { toolCallId: "c1", title: "ls", kind: "execute", rawInput: { command: "ls" } });
    update(s, { sessionUpdate: "agent_message_chunk", content: { type: "text", text: " 名前案 " } });
    await tick();
  });
  const text = await geminiProvider({ spawn: agent.spawn, authFor: async () => ({ mode: "api_key", apiKey: "AIza-2" }) }).ask("名前を付けて");
  assert.equal(text, "名前案");
  assert.equal(answer.outcome.optionId, "reject-once");
  assert.equal((await agent.waitFor("session/delete")).sessionId, "ses-1");
  assert.equal(agent.spawned[0].env.GEMINI_API_KEY, "AIza-2");
});

test("起動した ACP の CLI の pid を onAgentSpawned で知らせる（診断が今回の AI のプロセスを見分ける）", async () => {
  const agent = fakeAcpAgent();
  onPrompt(agent, async () => {});
  const pids: number[] = [];
  const spawn: typeof agent.spawn = (args, opts) => ({ ...agent.spawn(args, opts), pid: 321 });
  await cursorProvider({ spawn }).run(params({ onAgentSpawned: (pid) => pids.push(pid) }), recorder().cb, new AbortController().signal);
  assert.deepEqual(pids, [321]);
});

test("作業中に伝える: 預かった発言を送る前に指示が失敗したら、届かなかったことを知らせに残す", async () => {
  const agent = fakeAcpAgent({});
  const rec = recorder();
  agent.handle("session/prompt", async () => {
    await until(() => rec.control() !== null);
    rec.control()!.tell("これも");
    throw new Error("落ちた");
  });
  const result = await cursorProvider({ spawn: agent.spawn }).run(params(), rec.cb, new AbortController().signal);
  assert.equal(result.status, "failed");
  assert.match(rec.events.find((e) => e.type === "notice")?.message ?? "", /作業中に足した発言を AI に届けられませんでした/);
});

test("ACP: Lazy MCP の show_visual の呼び出しと結果から、説明付きの HTML の図を組み立てられる", async () => {
  const agent = fakeAcpAgent({ mcpCapabilities: { http: true } });
  const visual = { kind: "html", code: "<p>描画内容</p>", title: "図の題", lead: "図の前の説明" };
  const call = agyMcpCall("draw", "kickoff_chat", "show_visual", visual);
  const id = "v-abcd1234";
  const answers: string[] = [];
  onPrompt(agent, async (s, n) => {
    if (n > 0) return;
    update(s, { sessionUpdate: "tool_call", ...call, status: "pending" });
    answers.push((await permission(s, call)).outcome.optionId);
    update(s, { sessionUpdate: "tool_call_update", toolCallId: call.toolCallId, status: "completed", rawOutput: `visual_id: ${id}` });
  });
  const rec = recorder(() => ({ action: "deny", message: "" }));
  await guardedRun(cursorProvider({ spawn: agent.spawn }), params({ tools: [chatToolEndpoint(["show_visual"])] }), rec.cb, new AbortController().signal);
  assert.deepEqual(answers, ["allow-once"]);
  assert.equal(rec.approvals.length, 0);
  assert.deepEqual([...collectAgentVisuals(rec.events).values()], [{ id, ...visual, shownBy: call.toolCallId, updatedBy: [] }]);
});

test("1 回だけ聞く（askDefault / モデル・深さ指定）: 1 プッシュ既定は AI お任せ、Gemini（models あり）だけ session/set_config_option で指定を反映し Cursor は既定のまま聞く", async () => {
  const geminiAgent = fakeAcpAgent();
  const modelCfg = {
    id: "model",
    name: "Model",
    category: "model",
    type: "select",
    currentValue: "gemini-2.5-flash",
    options: [{ value: "gemini-2.5-flash", name: "Flash" }, { value: "gemini-2.5-pro", name: "Pro" }],
  };
  const thoughtCfg = {
    id: "thought_level",
    name: "Thought",
    category: "thought_level",
    type: "select",
    currentValue: "medium",
    options: [{ value: "low", name: "Low" }, { value: "medium", name: "Medium" }, { value: "high", name: "High" }],
  };
  geminiAgent.handle("session/new", () => ({
    sessionId: "ses-1",
    modes: { currentModeId: "default", availableModes: [{ id: "default", name: "Default" }] },
    configOptions: [modelCfg, thoughtCfg],
  }));
  geminiAgent.handle("session/set_config_option", (p) => {
    const req = p as { configId: string; value: string };
    return {
      configOptions: [
        req.configId === "model" ? { ...modelCfg, currentValue: req.value } : { ...modelCfg, currentValue: "gemini-2.5-pro" },
        req.configId === "thought_level" ? { ...thoughtCfg, currentValue: req.value } : thoughtCfg,
      ],
    };
  });
  const gemini = geminiProvider({ spawn: geminiAgent.spawn });
  assert.deepEqual(await gemini.askDefault(), { model: null, model_label: null, effort: null });

  onPrompt(geminiAgent, async (s) => {
    update(s, { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "pro-answer" } });
    await tick();
  });
  const gemText = await gemini.ask("質問", { modelId: "gemini-2.5-pro", effort: "high" });
  assert.equal(gemText, "pro-answer");
  const configCalls = geminiAgent.requests.filter((r) => r.method === "session/set_config_option").map((r) => r.params);
  assert.deepEqual(configCalls, [
    { sessionId: "ses-1", configId: "model", value: "gemini-2.5-pro" },
    { sessionId: "ses-1", configId: "thought_level", value: "high" },
  ]);

  const cursorAgent = fakeAcpAgent();
  const cursor = cursorProvider({ spawn: cursorAgent.spawn });
  assert.deepEqual(await cursor.askDefault(), { model: null, model_label: null, effort: null });
  onPrompt(cursorAgent, async (s) => {
    update(s, { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "cursor-default" } });
    await tick();
  });
  const curText = await cursor.ask("質問", { modelId: "ignored-model", effort: "high" });
  assert.equal(curText, "cursor-default");
  assert.equal(cursorAgent.requests.filter((r) => r.method === "session/set_config_option").length, 0);
});
