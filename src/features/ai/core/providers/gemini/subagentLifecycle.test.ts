// Antigravity サブエージェントの入れ子（孫）再帰追跡・深さ上限・session/resume 境界・中断時安全化の結合テスト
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

const encodeVarintField = (field: number, value: number) => concatBytes(encodeVarint((field << 3) | 0), encodeVarint(value));
const encodeBytesField = (field: number, payload: Uint8Array) => concatBytes(encodeVarint((field << 3) | 2), encodeVarint(payload.length), payload);
const utf8 = (s: string) => new TextEncoder().encode(s);

function concatBytes(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
  let off = 0;
  for (const p of parts) {
    out.set(p, off);
    off += p.length;
  }
  return out;
}

function invokePayload(toolCallId: string, conversationId: string, logUri: string): Uint8Array {
  const meta = encodeBytesField(4, concatBytes(encodeBytesField(1, utf8(toolCallId)), encodeBytesField(2, utf8("invoke_subagent"))));
  const out = encodeBytesField(1, utf8(`Created:\n${JSON.stringify({ conversationId, logAbsoluteUri: logUri })}`));
  return concatBytes(encodeBytesField(5, meta), encodeBytesField(140, encodeBytesField(2, out)));
}

function plannerPayload(callIds: string[]): Uint8Array {
  return encodeBytesField(20, concatBytes(...callIds.map((id) => encodeBytesField(7, encodeBytesField(1, utf8(id))))));
}

function stepCallPayload(callId: string): Uint8Array {
  return encodeBytesField(5, encodeBytesField(4, encodeBytesField(1, utf8(callId))));
}

function idlePayload(convId: string, response: string): Uint8Array {
  const body = `Subagent ${convId} has gone idle. This was the subagent's most recent response: ${response}`;
  return concatBytes(
    encodeVarintField(1, 101),
    encodeBytesField(114, concatBytes(encodeBytesField(1, utf8("sender=system")), encodeBytesField(4, concatBytes(encodeBytesField(3, utf8("system")), encodeBytesField(4, utf8(body)))))),
  );
}

function writeDb(dbPath: string, rows: { idx: number; payload: Uint8Array }[]): void {
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const db = new DatabaseSync(dbPath);
  try {
    db.exec("CREATE TABLE IF NOT EXISTS steps (idx INTEGER PRIMARY KEY, step_payload BLOB)");
    const stmt = db.prepare("INSERT INTO steps (idx, step_payload) VALUES (?, ?)");
    for (const r of rows) stmt.run(r.idx, r.payload);
  } finally {
    db.close();
  }
}

function writeJsonl(filePath: string, lines: Record<string, unknown>[]): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, `${lines.map((l) => JSON.stringify(l)).join("\n")}\n`, "utf8");
}

afterEach(() => vi.useRealTimers());

test("Antigravity 入れ子サブエージェント: 孫の起動・内部手順・個別完了（parent 付き）を追跡し、深さ上限超過時は通常ツール結果にする", async () => {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  const home = tempDir();
  const agyDir = path.join(home, ".gemini", "antigravity-cli");
  const parentDb = path.join(agyDir, "conversations", "ses-1.db");
  const full = (cid: string) => path.join(agyDir, "brain", cid, ".system_generated", "logs", "transcript_full.jsonl");
  const cdb = (cid: string) => path.join(agyDir, "conversations", `${cid}.db`);

  const agent = agyAgent();
  onPrompt(agent, async () => {
    // ルート → c1(depth 1) → c2(depth 2) → c3(depth 3) → c4(depth 4) → c5(上限超過: 通常ツール結果)
    update(agent, { sessionUpdate: "tool_call", toolCallId: "root-sub", kind: "other", name: "invoke_subagent", status: "completed", rawInput: { Role: "L1" } });
    writeDb(parentDb, [{ idx: 1, payload: invokePayload("root-sub", "c1", pathToFileURL(full("c1")).href) }]);
    await tick();

    const chain = [
      { cid: "c1", next: "c2", call: "call_l2", role: "L2" },
      { cid: "c2", next: "c3", call: "call_l3", role: "L3" },
      { cid: "c3", next: "c4", call: "call_l4", role: "L4" },
      { cid: "c4", next: "c5", call: "call_l5", role: "L5" },
    ];
    for (const step of chain) {
      writeDb(cdb(step.cid), [{ idx: 1, payload: plannerPayload([step.call]) }, { idx: 2, payload: stepCallPayload(step.call) }]);
      writeJsonl(full(step.cid), [
        { step_index: 1, type: "PLANNER_RESPONSE", model: "gemini-4-neon", tool_calls: [{ name: "invoke_subagent", args: { Role: step.role, TypeName: "research", Prompt: "go" } }] },
        { step_index: 2, type: "GENERIC", status: "DONE", content: `Created:\n${JSON.stringify({ conversationId: step.next, logAbsoluteUri: pathToFileURL(full(step.next)).href })}` },
      ]);
    }
    // c4 が c5 を通常ツールとして完了した後に c4 が親 c3 へ報告して閉じる
    await vi.advanceTimersByTimeAsync(500);

    // c4 を完了（send_message で c3 へ報告）
    writeDb(cdb("c4"), [{ idx: 3, payload: plannerPayload(["call_hb4"]) }, { idx: 4, payload: stepCallPayload("call_hb4") }]);
    fs.appendFileSync(
      full("c4"),
      `${[
        JSON.stringify({ step_index: 3, type: "PLANNER_RESPONSE", model: "gemini-4-neon", tool_calls: [{ name: "send_message", args: { Recipient: "c3", Message: "L4報告" } }] }),
        JSON.stringify({ step_index: 4, type: "GENERIC", status: "DONE", content: "Created At: x\nSent" }),
      ].join("\n")}\n`,
    );
    await vi.advanceTimersByTimeAsync(500);
  });

  const rec = recorder();
  await geminiProvider({ spawn: agent.spawn, env: { HOME: home } }).run(agyParams({ sandbox: null }), rec.cb, new AbortController().signal);

  // c1〜c4 は subagent(running) が発行されている（c1 はリンク時・モデル確定時の 2 回可）が、深さ上限を超える c5 は登録されない
  const linkedTasks = [...new Set(rec.events.filter((e) => e.type === "subagent" && e.status === "running").map((e) => e.task_id))];
  assert.deepEqual(linkedTasks, ["c1", "c2", "c3", "c4"]);
  // depth=4 の c4 が起動した call_l5 は上限超過のため通常ツール結果として閉じられる
  assert.equal(rec.events.some((e) => e.type === "tool_result" && e.tool_use_id === "c4:call_l5" && e.parent === "c3:call_l4"), true);
  // c4 の完了時は起動時と同じ parent="c2:call_l3" を付けた tool_result が出る
  assert.deepEqual(
    rec.events.find((e) => e.type === "tool_result" && e.tool_use_id === "c3:call_l4"),
    { type: "tool_result", tool_use_id: "c3:call_l4", content: "L4報告", is_error: false, parent: "c2:call_l3" },
  );
});

test("Antigravity session/resume: 親 DB の過去ターン残骸・過去 idle で誤リンクや誤完了しない", async () => {
  const home = tempDir();
  const agyDir = path.join(home, ".gemini", "antigravity-cli");
  const parentDb = path.join(agyDir, "conversations", "ses-r.db");
  const fullNew = path.join(agyDir, "brain", "conv-new", ".system_generated", "logs", "transcript_full.jsonl");
  const fullOld = path.join(agyDir, "brain", "conv-old", ".system_generated", "logs", "transcript_full.jsonl");

  // 再開前に既に過去ターンのリンク（idx=1）と過去 idle（idx=2）が親 DB に存在する
  writeDb(parentDb, [
    { idx: 1, payload: invokePayload("call-reuse", "conv-old", pathToFileURL(fullOld).href) },
    { idx: 2, payload: idlePayload("conv-old", "古い応答") },
    { idx: 3, payload: idlePayload("conv-new", "もし過去の同ID行があっても無視") },
  ]);
  writeJsonl(fullOld, [{ step_index: 1, type: "PLANNER_RESPONSE", model: "gemini-3.5-flash-lite", content: "old" }]);
  writeJsonl(fullNew, [{ step_index: 1, type: "PLANNER_RESPONSE", model: "gemini-4-neon", content: "new" }]);

  const agent = agyAgent({ sessionCapabilities: { resume: {} } });
  agent.handle("session/resume", () => ({ sessionId: "ses-r" }));
  onPrompt(agent, async (s) => {
    update(s, { sessionUpdate: "tool_call", toolCallId: "call-reuse", kind: "other", name: "invoke_subagent", status: "completed", rawInput: { Role: "NewTurn" } }, "ses-r");
    // 新ターンの行 idx=4 として書かれる
    writeDb(parentDb, [{ idx: 4, payload: invokePayload("call-reuse", "conv-new", pathToFileURL(fullNew).href) }]);
    await tick();
  });

  const rec = recorder();
  await geminiProvider({ spawn: agent.spawn, env: { HOME: home } }).run(agyParams({ resumeSessionId: "ses-r", sandbox: null }), rec.cb, new AbortController().signal);

  const running = rec.events.filter((e) => e.type === "subagent" && e.status === "running");
  assert.equal(running.length, 1);
  assert.equal(running[0].task_id, "conv-new");
  // 過去ターンの idx=3 の idle では完了扱いにならない
  assert.equal(rec.events.some((e) => e.type === "subagent" && e.status === "completed"), false);
});

test("Antigravity tracker.stop: cancelled や二重 stop() で完了扱いにせず、タイマーを安全に止める", () => {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  const agyDir = tempDir();
  const dbPath = path.join(agyDir, "conversations", "ses-stop.db");
  const fullLog = path.join(agyDir, "brain", "conv-stop", ".system_generated", "logs", "transcript_full.jsonl");
  writeDb(dbPath, [{ idx: 1, payload: invokePayload("call-s", "conv-stop", pathToFileURL(fullLog).href) }]);
  writeJsonl(fullLog, [{ step_index: 1, type: "PLANNER_RESPONSE", model: "gemini-4-neon", content: "途中" }]);

  const emitted: unknown[] = [];
  const tracker = createAgySubagentTracker({
    sessionId: "ses-stop",
    agyDir,
    knownModels: () => [],
    cb: { emit: (e) => emitted.push(e) },
    onLinked: () => {},
    pollMs: 500,
  });

  tracker.noteLaunch("call-s", { description: "Stop", prompt: null, subagentType: null });
  assert.equal(vi.getTimerCount(), 1);

  // stop("cancelled") は追記や完了を出さずタイマー停止だけ行う
  writeDb(dbPath, [{ idx: 2, payload: idlePayload("conv-stop", "終了") }]);
  tracker.stop("cancelled");
  tracker.stop("cancelled");
  assert.equal(vi.getTimerCount(), 0);
  assert.equal(tracker.isClosed?.("call-s"), false);
  assert.equal((emitted as { status?: string }[]).some((e) => e.status === "completed"), false);
});
