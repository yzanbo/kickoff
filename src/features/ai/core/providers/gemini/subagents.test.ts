// Antigravity（agy 1.5.30）のサブエージェント実行記録（conversations/<id>.db と transcript.jsonl）の読み取りと並行起動の対応付け
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";
import { test } from "vitest";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { recorder } from "@/features/ai/core/providers/testing/contract";
import { agyAgent, agyParams, onPrompt, update } from "@/features/ai/core/providers/testing/acp";
import { geminiProvider } from "./provider";
import { extractInvokeSubagentLink, parseAgyTranscriptModel, readParentSubagentLinks } from "./subagentRecords";

/** テスト用の最小 protobuf エンコーダ（varint と length-delimited） */
function encodeVarint(value: number): Uint8Array {
  const bytes: number[] = [];
  let n = value >>> 0;
  while (n >= 0x80) {
    bytes.push((n & 0x7f) | 0x80);
    n >>>= 7;
  }
  bytes.push(n);
  return new Uint8Array(bytes);
}

function encodeBytesField(field: number, payload: Uint8Array): Uint8Array {
  const tag = encodeVarint((field << 3) | 2);
  const len = encodeVarint(payload.length);
  const out = new Uint8Array(tag.length + len.length + payload.length);
  out.set(tag, 0);
  out.set(len, tag.length);
  out.set(payload, tag.length + len.length);
  return out;
}

function concatBytes(...parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((sum, p) => sum + p.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

const utf8 = (s: string) => new TextEncoder().encode(s);

/** agy 1.5.30 の invoke_subagent step_payload（f5.f4 に toolCallId・名前、f140.f2.f1 に子会話 JSON）を組み立てる */
function buildInvokeStepPayload(toolCallId: string, conversationId: string, logPath: string): Uint8Array {
  const toolCall = concatBytes(encodeBytesField(1, utf8(toolCallId)), encodeBytesField(2, utf8("invoke_subagent")));
  const meta = encodeBytesField(4, toolCall);
  const outputJson = JSON.stringify({ conversationId, logAbsoluteUri: pathToFileURL(logPath).href }, null, 2);
  const output = encodeBytesField(1, utf8(`Created the following subagent:\n${outputJson}`));
  const stepBody = encodeBytesField(2, output);
  return concatBytes(encodeBytesField(5, meta), encodeBytesField(140, stepBody));
}

function writeParentDb(dbPath: string, rows: { idx: number; payload: Uint8Array }[]): void {
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const db = new DatabaseSync(dbPath);
  try {
    db.exec("CREATE TABLE steps (idx INTEGER PRIMARY KEY, step_payload BLOB)");
    const stmt = db.prepare("INSERT INTO steps (idx, step_payload) VALUES (?, ?)");
    for (const row of rows) stmt.run(row.idx, row.payload);
  } finally {
    db.close();
  }
}

function writeChildTranscript(transcriptPath: string, model: string): void {
  fs.mkdirSync(path.dirname(transcriptPath), { recursive: true });
  const lines = [
    JSON.stringify({ step_index: 0, type: "SYSTEM_MESSAGE", content: "task" }),
    JSON.stringify({ step_index: 1, type: "PLANNER_RESPONSE", model, content: "ok" }),
  ];
  fs.writeFileSync(transcriptPath, `${lines.join("\n")}\n`, "utf8");
}

test("agy の transcript モデル名から、モデル ID と確認できた推論の深さだけを分ける", () => {
  const known = ["gemini-4-neon", "gemini-4-hydrogen", "gemini-pro-orchestrator-neon", "claude-sonnet-5-5"];
  assert.deepEqual(parseAgyTranscriptModel("gemini-4-neon-high", known), { model: "gemini-4-neon", effort: "high" });
  assert.deepEqual(parseAgyTranscriptModel("gemini-4-neon-low", known), { model: "gemini-4-neon", effort: "low" });
  assert.deepEqual(parseAgyTranscriptModel("gemini-4-hydrogen-tiered-high", known), { model: "gemini-4-hydrogen", effort: "high" });
  assert.deepEqual(parseAgyTranscriptModel("claude-sonnet-5-5-medium", known), { model: "claude-sonnet-5-5", effort: "medium" });
  // 深さのないモデル・確認できない深さは null のまま
  assert.deepEqual(parseAgyTranscriptModel("gemini-3.5-flash-lite", known), { model: "gemini-3.5-flash-lite", effort: null });
  assert.deepEqual(parseAgyTranscriptModel("gemini-pro-orchestrator-neon", known), { model: "gemini-pro-orchestrator-neon", effort: null });
  assert.equal(parseAgyTranscriptModel("  ", known), null);
});

test("親会話 DB の step_payload から、並行起動した各 toolCallId と子 conversationId を 1 対 1 で取り出す", () => {
  const dir = tempDir();
  const logA = path.join(dir, "brain", "conv-a", ".system_generated", "logs", "transcript.jsonl");
  const logB = path.join(dir, "brain", "conv-b", ".system_generated", "logs", "transcript.jsonl");
  const payloadA = buildInvokeStepPayload("call-a", "conv-a", logA);
  const payloadB = buildInvokeStepPayload("call-b", "conv-b", logB);
  assert.deepEqual(extractInvokeSubagentLink(payloadA), { toolCallId: "call-a", conversationId: "conv-a", logPath: logA });

  const dbPath = path.join(dir, "conversations", "ses-1.db");
  writeParentDb(dbPath, [
    { idx: 1, payload: utf8("not-a-subagent") },
    { idx: 2, payload: payloadA },
    { idx: 3, payload: payloadB },
  ]);
  const links = readParentSubagentLinks(dbPath, new Set(["call-a", "call-b"]));
  assert.deepEqual(links.get("call-a"), { toolCallId: "call-a", conversationId: "conv-a", logPath: logA });
  assert.deepEqual(links.get("call-b"), { toolCallId: "call-b", conversationId: "conv-b", logPath: logB });
});

test("Gemini（agy）の並行サブエージェント: 各カードの実行モデルと確認できた深さだけを出し、他セッションのツールも個々のカードへ振り分ける", async () => {
  const home = tempDir();
  const agyDir = path.join(home, ".gemini", "antigravity-cli");
  const logA = path.join(agyDir, "brain", "conv-a", ".system_generated", "logs", "transcript.jsonl");
  const logB = path.join(agyDir, "brain", "conv-b", ".system_generated", "logs", "transcript.jsonl");
  const dbPath = path.join(agyDir, "conversations", "ses-1.db");

  const agent = agyAgent();
  agent.handle("session/new", () => ({
    sessionId: "ses-1",
    modes: { currentModeId: "default", availableModes: [{ id: "default", name: "Default" }] },
    configOptions: [
      { id: "model", name: "Model", category: "model", type: "select", currentValue: "gemini-4-neon", options: [{ value: "gemini-4-neon", name: "Gemini 4 Neon" }, { value: "gemini-4-hydrogen", name: "Gemini 4 Hydrogen" }] },
      { id: "thought_level", name: "Thinking Level", category: "thought_level", type: "select", currentValue: "high", options: ["low", "medium", "high", "xhigh"].map((v) => ({ value: v, name: v })) },
    ],
  }));

  onPrompt(agent, (s) => {
    // 2 つのサブエージェントを並行起動（Alpha は深さのない flash_lite、Beta は neon-low）
    update(s, { sessionUpdate: "tool_call", toolCallId: "call-a", kind: "other", name: "invoke_subagent", title: "Run invoke_subagent", status: "in_progress", rawInput: { Role: "Alpha", TypeName: "research", Model: "flash_lite", Prompt: "A" } });
    update(s, { sessionUpdate: "tool_call", toolCallId: "call-b", kind: "other", name: "invoke_subagent", title: "Run invoke_subagent", status: "in_progress", rawInput: { Role: "Beta", TypeName: "research", Model: "inherit", Prompt: "B" } });
    // agy が親 DB と各子 transcript を書き出したあとに完了通知と各子のツールが届く
    writeParentDb(dbPath, [
      { idx: 2, payload: buildInvokeStepPayload("call-a", "conv-a", logA) },
      { idx: 3, payload: buildInvokeStepPayload("call-b", "conv-b", logB) },
    ]);
    writeChildTranscript(logA, "gemini-3.5-flash-lite");
    writeChildTranscript(logB, "gemini-4-neon-low");
    update(s, { sessionUpdate: "tool_call_update", toolCallId: "call-a", status: "completed" });
    update(s, { sessionUpdate: "tool_call_update", toolCallId: "call-b", status: "completed" });
    // call-b の起動後でも、conv-a のツールは call-a に、conv-b のツールは call-b に正しく入る
    update(s, { sessionUpdate: "tool_call", toolCallId: "r-a", kind: "read", title: "File a.txt", status: "completed", rawInput: { Path: "/w/a.txt" } }, "conv-a");
    update(s, { sessionUpdate: "tool_call", toolCallId: "r-b", kind: "read", title: "File b.txt", status: "completed", rawInput: { Path: "/w/b.txt" } }, "conv-b");
    // 対応付けられない別会話のツールは並行起動中のカードへ混ぜない
    update(s, { sessionUpdate: "tool_call", toolCallId: "r-unknown", kind: "read", title: "File x.txt", status: "completed", rawInput: { Path: "/w/x.txt" } }, "conv-unknown");
  });

  const rec = recorder();
  await geminiProvider({ spawn: agent.spawn, env: { HOME: home } }).run(agyParams({ sandbox: null }), rec.cb, new AbortController().signal);

  const subagentEvents = rec.events.filter((e) => e.type === "subagent");
  assert.deepEqual(subagentEvents, [
    { type: "subagent", task_id: "conv-a", tool_use_id: "call-a", description: "Alpha", subagent_type: "research", status: "running", model: "gemini-3.5-flash-lite" },
    { type: "subagent", task_id: "conv-b", tool_use_id: "call-b", description: "Beta", subagent_type: "research", status: "running", model: "gemini-4-neon" },
  ]);
  const subEfforts = rec.events.filter((e) => e.type === "effort" && e.agent_id !== undefined);
  assert.deepEqual(subEfforts, [{ type: "effort", level: "low", agent_id: "conv-b" }]);

  const nestedReads = rec.events.filter((e) => e.type === "tool_use" && e.parent !== undefined).map((e) => [e.id, e.parent]);
  assert.deepEqual(nestedReads, [
    ["conv-a:r-a", "call-a"],
    ["conv-b:r-b", "call-b"],
  ]);
});
