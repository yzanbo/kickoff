// agy のサブエージェントと計画モードの計画の文書: 読み方（純粋な関数）と、偽の agy での記録の形（本物の agy・アカウントは使わない）
import { test } from "vitest";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { recorder } from "@/features/ai/core/providers/testing/contract";
import { agyAgent, agyParams, onPrompt, update } from "@/features/ai/core/providers/testing/acp";
import { geminiProvider } from "./provider";
import { agyPlanFileOf, agySubagentOf, agyTodosOf } from "./tools";

/** agy 1.5.24 の invoke_subagent の呼び出し（確かめの記録の形） */
const SUBAGENT_CALL = { toolCallId: "t-sub", kind: "other", title: "Run invoke_subagent", status: "in_progress", rawInput: { Prompt: "hello.txt を読んで中身を答えてください", Role: "File Reader", TypeName: "general", Workspace: "/w" } } as const;

test("agy のサブエージェント: invoke_subagent の役目・依頼・種類を読み、ほかのツールは null", () => {
  assert.deepEqual(agySubagentOf(SUBAGENT_CALL), { description: "File Reader", prompt: "hello.txt を読んで中身を答えてください", subagentType: "general" });
  assert.deepEqual(agySubagentOf({ toolCallId: "t", title: "Run invoke_subagent", rawInput: {} }), { description: "サブエージェント", prompt: null, subagentType: null });
  assert.equal(agySubagentOf({ toolCallId: "t", kind: "execute", title: "ls", rawInput: { CommandLine: "ls" } }), null);
});

test("agy の計画の文書: brain/<会話>/implementation_plan.md への書き込み（場所はファイルの欄か、題の作業フォルダからの相対パス）。ほかのファイルは null", () => {
  const plan = "/Users/me/.gemini/antigravity-cli/brain/f821/implementation_plan.md";
  const content = "# 実装計画\n\n1. 読む";
  assert.deepEqual(agyPlanFileOf({ toolCallId: "t", kind: "edit", title: "File x", rawInput: { TargetFile: plan, Content: content } }, "/w"), { path: plan, content });
  assert.deepEqual(agyPlanFileOf({ toolCallId: "t", kind: "edit", title: "File ../../Users/me/.gemini/antigravity-cli/brain/f821/implementation_plan.md", rawInput: { ArtifactMetadata: { RequestFeedback: true } } }, "/tmp/w"), { path: plan, content: null });
  assert.equal(agyPlanFileOf({ toolCallId: "t", kind: "edit", rawInput: { TargetFile: "/w/implementation_plan.md" } }, "/w"), null, "作業場所の同じ名前のファイルは計画の文書でない");
  assert.equal(agyPlanFileOf({ toolCallId: "t", kind: "read", rawInput: { Path: plan } }, "/w"), null);
});

test("Gemini（agy）のサブエージェント: Agent の形の 1 行にし、ほかの会話から届いたツールをその下に出し、結果は作業の終わりに出す（発言・使用量は出さない）", async () => {
  const agent = agyAgent();
  onPrompt(agent, (s) => {
    update(s, { sessionUpdate: "tool_call", ...SUBAGENT_CALL });
    update(s, { sessionUpdate: "tool_call_update", toolCallId: "t-sub", status: "completed" });
    update(s, { sessionUpdate: "tool_call", toolCallId: "t-1", kind: "read", title: "File secret.txt", status: "pending", rawInput: { Path: "/outside/secret.txt" } }, "ses-sub");
    update(s, { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "サブエージェントの発言" } }, "ses-sub");
    update(s, { sessionUpdate: "usage_update", used: 999, size: 1_048_576 }, "ses-sub");
    update(s, { sessionUpdate: "tool_call_update", toolCallId: "t-1", status: "failed", rawOutput: "user denied permission" }, "ses-sub");
    update(s, { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "頼みました" } });
  });
  const rec = recorder();
  const result = await geminiProvider({ spawn: agent.spawn }).run(agyParams(), rec.cb, new AbortController().signal);
  const shapes = rec.events.filter((e) => e.type !== "init").map((e) => (e.type === "tool_use" ? [e.type, e.id, e.name, e.parent ?? null] : e.type === "tool_result" ? [e.type, e.tool_use_id, e.is_error, e.parent ?? null] : [e.type, e.text]));
  assert.deepEqual(shapes, [
    ["tool_use", "t-sub", "Agent", null],
    ["tool_use", "ses-sub:t-1", "Read", "t-sub"],
    ["tool_result", "ses-sub:t-1", true, "t-sub"],
    ["text", "頼みました"],
    ["tool_result", "t-sub", false, null],
  ]);
  assert.deepEqual(rec.events.find((e) => e.name === "Agent").input, { description: "File Reader", prompt: "hello.txt を読んで中身を答えてください", subagent_type: "general" });
  assert.equal(result.context, undefined, "サブエージェントの使用量を親のコンテキストにしない");
});

test("Gemini（agy）のサブエージェント: 止めたら結果を出さない（記録の終わりで中断に数える）。起動していなければほかの会話の知らせは読み飛ばす", async () => {
  const stopped = agyAgent();
  onPrompt(stopped, (s) => {
    update(s, { sessionUpdate: "tool_call", ...SUBAGENT_CALL, status: "completed" });
    return "cancelled";
  });
  const rec = recorder();
  await geminiProvider({ spawn: stopped.spawn }).run(agyParams(), rec.cb, new AbortController().signal);
  assert.equal(rec.events.filter((e) => e.type === "tool_result").length, 0);

  const alone = agyAgent();
  onPrompt(alone, (s) => {
    update(s, { sessionUpdate: "tool_call", toolCallId: "t-1", kind: "read", title: "File a", rawInput: { Path: "/w/a" } }, "ses-other");
  });
  const rec2 = recorder();
  await geminiProvider({ spawn: alone.spawn }).run(agyParams(), rec2.cb, new AbortController().signal);
  assert.equal(rec2.events.filter((e) => e.type === "tool_use").length, 0);
});

test("Gemini（agy）の計画モード: 書いた計画の文書を、作業の終わりに ExitPlanMode の形で出す（中身は文書の最後の形。計画モードでなければ出さない）", async () => {
  const dir = path.join(tempDir(), "brain", "ses-1");
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, "implementation_plan.md");
  const script = (s: Parameters<Parameters<typeof onPrompt>[1]>[0]) => {
    update(s, { sessionUpdate: "tool_call", toolCallId: "t-plan", kind: "edit", title: "File plan", status: "in_progress", rawInput: { TargetFile: file, Content: "# 初めの計画" } });
    fs.writeFileSync(file, "# 計画\n\n1. 読む\n2. 直す");
    update(s, { sessionUpdate: "tool_call_update", toolCallId: "t-plan", status: "completed" });
  };
  const planned = agyAgent();
  onPrompt(planned, script);
  const rec = recorder();
  await geminiProvider({ spawn: planned.spawn }).run(agyParams({ permissionMode: "plan", sandbox: null }), rec.cb, new AbortController().signal);
  const plan = rec.events.find((e) => e.type === "tool_use" && e.name === "ExitPlanMode");
  assert.deepEqual(plan, { type: "tool_use", id: "plan-u-1", name: "ExitPlanMode", input: { plan: "# 計画\n\n1. 読む\n2. 直す", planFilePath: file } });
  assert.deepEqual(rec.events.at(-1), { type: "tool_result", tool_use_id: "plan-u-1", content: "", is_error: false });

  const normal = agyAgent();
  onPrompt(normal, script);
  const rec2 = recorder();
  await geminiProvider({ spawn: normal.spawn }).run(agyParams({ sandbox: null }), rec2.cb, new AbortController().signal);
  assert.equal(rec2.events.some((e) => e.type === "tool_use" && e.name === "ExitPlanMode"), false);
});

test("agy の ToDo（update_steps）: 5 つの状態を共通の形にして cb.todos へ渡し、tool_use 名は元のまま残す。サブエージェントの分は無視する", async () => {
  const steps = [
    { title: "読む", status: "done" },
    { title: "直す", status: "in_progress" },
    { title: "試す", status: "pending" },
    { title: "壊れた", status: "failed" },
    { title: "省く", status: "skipped" },
  ];
  assert.deepEqual(agyTodosOf({ toolCallId: "t", title: "Run update_steps", rawInput: { steps } }), [
    { id: null, content: "読む", status: "completed" },
    { id: null, content: "直す", status: "in_progress" },
    { id: null, content: "試す", status: "pending" },
    { id: null, content: "壊れた", status: "failed" },
    { id: null, content: "省く", status: "cancelled" },
  ]);
  assert.equal(agyTodosOf({ toolCallId: "t", title: "ls", rawInput: {} }), null);

  const agent = agyAgent();
  onPrompt(agent, (s) => {
    update(s, { sessionUpdate: "tool_call", toolCallId: "t-todo", kind: "other", title: "Run update_steps", status: "in_progress", rawInput: { steps } });
    update(s, { sessionUpdate: "tool_call_update", toolCallId: "t-todo", status: "completed", rawInput: { steps } });
    update(s, { sessionUpdate: "tool_call", toolCallId: "t-sub-todo", kind: "other", title: "Run update_steps", status: "completed", rawInput: { steps: [{ title: "子", status: "pending" }] } }, "ses-sub");
  });
  const rec = recorder();
  await geminiProvider({ spawn: agent.spawn }).run(agyParams({ sandbox: null }), rec.cb, new AbortController().signal);
  assert.equal(rec.todos.length, 1);
  assert.equal(rec.todos[0].items.length, 5);
  assert.equal(rec.events.some((e) => e.type === "tool_use" && e.name === "TodoWrite"), false);
  assert.ok(rec.events.some((e) => e.type === "tool_use" && e.name === "Run update_steps"));
});
