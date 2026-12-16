// Antigravity（agy 1.5.30）のサブエージェント実行記録（conversations/<id>.db と transcript.jsonl）の読み取りと並行起動の対応付け
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";
import { afterEach, test, vi } from "vitest";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { recorder } from "@/features/ai/core/providers/testing/contract";
import { agyAgent, agyParams, onPrompt, tick, update } from "@/features/ai/core/providers/testing/acp";
import { geminiProvider } from "./provider";
import { createAgySubagentTracker } from "./subagents";
import { extractInvokeSubagentLink, parseAgyTranscriptModel, readParentSubagentLinks, type AgySubagentLink } from "./subagentRecords";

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

function encodeRawVarintField(field: number, varintBytes: number[]): Uint8Array {
  return concatBytes(encodeVarint((field << 3) | 0), new Uint8Array(varintBytes));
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
function buildInvokeStepPayload(toolCallId: string, conversationId: string, logUri: string, opts?: { prompt?: string; negativeVarint?: boolean }): Uint8Array {
  const toolCall = concatBytes(
    encodeBytesField(1, utf8(toolCallId)),
    encodeBytesField(2, utf8("invoke_subagent")),
    ...(opts?.prompt ? [encodeBytesField(3, utf8(opts.prompt))] : []),
  );
  const meta = encodeBytesField(4, toolCall);
  const outputJson = JSON.stringify({ conversationId, logAbsoluteUri: logUri }, null, 2);
  const output = encodeBytesField(1, utf8(`Created the following subagent:\n${outputJson}`));
  const stepBody = encodeBytesField(2, output);
  const prefix = opts?.negativeVarint ? [encodeRawVarintField(3, [0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0x01])] : [];
  return concatBytes(...prefix, encodeBytesField(5, meta), encodeBytesField(140, stepBody));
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
  // 深さのないモデル・確認できない深さ・Codex 固有深さ名を含むモデル名は誤分割しない
  assert.deepEqual(parseAgyTranscriptModel("gemini-3.5-flash-lite", known), { model: "gemini-3.5-flash-lite", effort: null });
  assert.deepEqual(parseAgyTranscriptModel("gemini-pro-orchestrator-neon", known), { model: "gemini-pro-orchestrator-neon", effort: null });
  assert.deepEqual(parseAgyTranscriptModel("gemini-ultra", known), { model: "gemini-ultra", effort: null });
  assert.deepEqual(parseAgyTranscriptModel("gemini-max", known), { model: "gemini-max", effort: null });
  assert.deepEqual(parseAgyTranscriptModel("gemini-persistent", known), { model: "gemini-persistent", effort: null });
  assert.equal(parseAgyTranscriptModel("  ", known), null);
});

test("親会話 DB の step_payload から、並行起動した各 toolCallId と子 conversationId を 1 対 1 で取り出す", () => {
  const dir = tempDir();
  const logA = path.join(dir, "brain", "conv-a", ".system_generated", "logs", "transcript.jsonl");
  const logB = path.join(dir, "brain", "conv-b", ".system_generated", "logs", "transcript.jsonl");
  const payloadA = buildInvokeStepPayload("call-a", "conv-a", pathToFileURL(logA).href);
  const payloadB = buildInvokeStepPayload("call-b", "conv-b", pathToFileURL(logB).href);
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
      { idx: 2, payload: buildInvokeStepPayload("call-a", "conv-a", pathToFileURL(logA).href) },
      { idx: 3, payload: buildInvokeStepPayload("call-b", "conv-b", pathToFileURL(logB).href) },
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

afterEach(() => vi.useRealTimers());

test("step_payload の入力 Prompt 内 JSON を誤抽出せず、10 バイト varint・エスケープ URI・カーソル走査を正しく扱う", () => {
  const dir = tempDir();
  const realLog = path.join(dir, "a&b", "transcript.jsonl");
  // Prompt 側の偽 conversationId・10 バイト負数 varint・\u0026 を含む URI を混ぜた payload
  const escapedUri = pathToFileURL(realLog).href.replace("&", "\\u0026");
  const toolCall = concatBytes(encodeBytesField(1, utf8("call-real")), encodeBytesField(2, utf8("invoke_subagent")), encodeBytesField(3, utf8('{"conversationId": "fake-in-prompt"}')));
  const output = encodeBytesField(1, utf8(`Created the following subagent:\n{"conversationId":"conv-real","logAbsoluteUri":"${escapedUri}"}`));
  const payloadReal = concatBytes(encodeRawVarintField(3, [0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0x01]), encodeBytesField(5, toolCall), encodeBytesField(140, encodeBytesField(2, output)));
  assert.deepEqual(extractInvokeSubagentLink(payloadReal), { toolCallId: "call-real", conversationId: "conv-real", logPath: realLog });

  // カーソル停止（f5 のみ・出力未追記の行で止める）と onAnyLink 先行書込キャッシュ、全件解決での早期終了
  const pendingPayload = encodeBytesField(5, encodeBytesField(4, concatBytes(encodeBytesField(1, utf8("call-wait")), encodeBytesField(2, utf8("invoke_subagent")))));
  const dbPath = path.join(dir, "conversations", "ses-cur.db");
  writeParentDb(dbPath, [
    { idx: 1, payload: utf8("other") },
    { idx: 2, payload: payloadReal },
    { idx: 3, payload: pendingPayload },
    { idx: 4, payload: buildInvokeStepPayload("call-later", "conv-later", pathToFileURL(realLog).href) },
  ]);
  let cursor = -1;
  const cached: AgySubagentLink[] = [];
  const first = readParentSubagentLinks(dbPath, new Set(["call-later"]), {
    afterIdx: cursor,
    onCursor: (idx) => (cursor = idx),
    onAnyLink: (link) => cached.push(link),
  });
  assert.equal(first.get("call-later")?.conversationId, "conv-later");
  assert.equal(cursor, 2, "出力未追記行 idx=3 でカーソルを止める");
  assert.deepEqual(cached.map((l) => l.toolCallId), ["call-real", "call-later"]);

  // 全件解決時の早期終了（call-real は idx=2 で解決するため idx=3 を踏まない）
  cursor = -1;
  const early = readParentSubagentLinks(dbPath, new Set(["call-real"]), { afterIdx: cursor, onCursor: (idx) => (cursor = idx) });
  assert.equal(early.get("call-real")?.conversationId, "conv-real");
  assert.equal(cursor, 2);
});

test("Antigravity tracker: 不在 logPath の既定パス補完・stop 時のモデル変更追従・失敗時 dropLaunch によるポーリング停止", () => {
  vi.useFakeTimers();
  const agyDir = tempDir();
  const dbPath = path.join(agyDir, "conversations", "ses-t.db");
  const fallbackLog = path.join(agyDir, "brain", "conv-1", ".system_generated", "logs", "transcript.jsonl");
  const emitted: unknown[] = [];
  const tracker = createAgySubagentTracker({
    sessionId: "ses-t",
    agyDir,
    knownModels: () => ["gemini-4-neon"],
    cb: { emit: (e) => emitted.push(e) },
    onLinked: () => {},
    pollMs: 500,
  });

  writeParentDb(dbPath, [{ idx: 1, payload: buildInvokeStepPayload("call-1", "conv-1", pathToFileURL(path.join(agyDir, "missing.jsonl")).href) }]);
  writeChildTranscript(fallbackLog, "gemini-4-neon-low");
  tracker.noteLaunch("call-1", { description: "A", prompt: null, subagentType: "research" });
  // logPath が実在しない場合は defaultTranscriptPath へフォールバックし、未完了サブエージェントがある間はポーリングを継続する
  assert.equal(vi.getTimerCount(), 1);
  assert.deepEqual(emitted, [
    { type: "subagent", task_id: "conv-1", tool_use_id: "call-1", description: "A", subagent_type: "research", status: "running", model: "gemini-4-neon" },
    { type: "effort", level: "low", agent_id: "conv-1" },
    { type: "text", text: "ok", parent: "call-1" },
  ]);

  // 失敗で除外された未解決起動を除き、全起動が無くなればタイマーを止める
  tracker.noteLaunch("call-fail", { description: "Fail", prompt: null, subagentType: null });
  assert.equal(vi.getTimerCount(), 1);
  tracker.dropLaunch?.("call-fail");
  assert.equal(vi.getTimerCount(), 1);

  // stop() 時に追記されたモデル・深さ変更へ追従し、タイマーを停止する
  emitted.length = 0;
  fs.appendFileSync(fallbackLog, `${JSON.stringify({ step_index: 2, type: "PLANNER_RESPONSE", model: "gemini-4-neon-high", content: "" })}\n`, "utf8");
  tracker.stop();
  assert.equal(vi.getTimerCount(), 0);
  assert.deepEqual(emitted, [{ type: "effort", level: "high", agent_id: "conv-1" }]);

  // 未完了だけ残った状態でも dropLaunch で全件除外されれば即座にタイマー停止する
  const tracker2 = createAgySubagentTracker({
    sessionId: "ses-t2",
    agyDir,
    knownModels: () => [],
    cb: { emit: () => {} },
    onLinked: () => {},
    pollMs: 500,
  });
  tracker2.noteLaunch("only-fail", { description: "Fail", prompt: null, subagentType: null });
  assert.equal(vi.getTimerCount(), 1);
  tracker2.dropLaunch?.("only-fail");
  assert.equal(vi.getTimerCount(), 0);
});

test("Antigravity サブエージェント: invoke_subagent 失敗でポーリング停止、session/resume 選択肢空時は catalog へフォールバックする", async () => {
  const home = tempDir();
  const agyDir = path.join(home, ".gemini", "antigravity-cli");
  const logR = path.join(agyDir, "brain", "conv-r", ".system_generated", "logs", "transcript.jsonl");
  const a1 = agyAgent({ sessionCapabilities: { resume: {} } });
  a1.handle("session/new", () => ({
    sessionId: "ses-1",
    configOptions: [{ id: "model", name: "M", category: "model", type: "select", currentValue: "custom-model-high", options: [{ value: "custom-model-high", name: "Custom" }] }],
  }));
  const a2 = agyAgent({ sessionCapabilities: { resume: {} } });
  a2.handle("session/resume", () => ({ sessionId: "ses-2", configOptions: [] }));
  onPrompt(a2, async (s) => {
    update(s, { sessionUpdate: "tool_call", toolCallId: "fail-1", kind: "other", name: "invoke_subagent", status: "in_progress", rawInput: { Role: "Bad", TypeName: "research" } }, "ses-2");
    await tick();
    update(s, { sessionUpdate: "tool_call_update", toolCallId: "fail-1", status: "failed" }, "ses-2");
    await tick();
    // 失敗で dropLaunch 済みのため、後から DB へ fail-1 が書かれても追跡対象へ戻らない
    writeParentDb(path.join(agyDir, "conversations", "ses-2.db"), [
      { idx: 1, payload: buildInvokeStepPayload("fail-1", "conv-fail", pathToFileURL(logR).href) },
      { idx: 2, payload: buildInvokeStepPayload("ok-1", "conv-r", pathToFileURL(logR).href) },
    ]);
    writeChildTranscript(logR, "custom-model-high");
    update(s, { sessionUpdate: "tool_call", toolCallId: "ok-1", kind: "other", name: "invoke_subagent", status: "completed", rawInput: { Role: "Good", TypeName: "research" } }, "ses-2");
  });
  let turn = 0;
  const provider = geminiProvider({ spawn: (args, opts) => (turn++ === 0 ? a1 : a2).spawn(args, opts), env: { HOME: home } });
  await provider.run(agyParams({ sandbox: null }), recorder().cb, new AbortController().signal);
  const rec = recorder();
  await provider.run(agyParams({ resumeSessionId: "ses-2", sandbox: null }), rec.cb, new AbortController().signal);
  assert.deepEqual(rec.events.filter((e) => e.type === "subagent"), [
    { type: "subagent", task_id: "conv-r", tool_use_id: "ok-1", description: "Good", subagent_type: "research", status: "running", model: "custom-model-high" },
  ]);
  assert.equal(rec.events.some((e) => e.type === "effort" && e.agent_id === "conv-r"), false);
});
