// Antigravity サブエージェントの入れ子（孫）再帰追跡・深さ上限・session/resume 境界・中断時安全化の結合テスト
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";
import { afterEach, test, vi } from "vitest";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { recorder } from "@/features/ai/core/providers/testing/contract";
import { agyAgent, agyParams, agyPermission, guardedRun, onPrompt, tick, update } from "@/features/ai/core/providers/testing/acp";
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

function agentMessagePayload(sender: string, body: string): Uint8Array {
  const detail = concatBytes(encodeBytesField(3, utf8(sender)), encodeBytesField(4, utf8(body)));
  return concatBytes(
    encodeVarintField(1, 101),
    encodeBytesField(114, concatBytes(encodeBytesField(1, utf8(`sender=${sender}`)), encodeBytesField(3, utf8("agent_message")), encodeBytesField(4, detail))),
  );
}

test("Antigravity 通知キャッシュ・model 欠落完了・子 DB 遅延: 並行未リンク通知の回収と逆順/未閉じ防止", async () => {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  const home = tempDir();
  const agyDir = path.join(home, ".gemini", "antigravity-cli");
  const parentDb = path.join(agyDir, "conversations", "ses-1.db");
  const c1Compact = path.join(agyDir, "brain", "c1", ".system_generated", "logs", "transcript.jsonl");
  const c2Full = path.join(agyDir, "brain", "c2", ".system_generated", "logs", "transcript_full.jsonl");
  const c3Full = path.join(agyDir, "brain", "c3", ".system_generated", "logs", "transcript_full.jsonl");
  const db3 = path.join(agyDir, "conversations", "c3.db");

  const agent = agyAgent();
  onPrompt(agent, async (s) => {
    // 1) c1（model なし完了）・c2（並行未リンク）・c3（子 DB 遅延検証）を起動し、c2 のリンク前に親 DB へ agent_message と idle を書く
    update(s, { sessionUpdate: "tool_call", toolCallId: "sub-1", kind: "other", name: "invoke_subagent", status: "completed", rawInput: { Role: "NoModel" } });
    update(s, { sessionUpdate: "tool_call", toolCallId: "sub-2", kind: "other", name: "invoke_subagent", status: "completed", rawInput: { Role: "LateLink" } });
    update(s, { sessionUpdate: "tool_call", toolCallId: "sub-3", kind: "other", name: "invoke_subagent", status: "completed", rawInput: { Role: "DbLag" } });
    writeDb(parentDb, [
      { idx: 1, payload: invokePayload("sub-1", "c1", pathToFileURL(c1Compact).href) },
      { idx: 2, payload: agentMessagePayload("c2", "c2のキャッシュ全文") },
      { idx: 3, payload: idlePayload("c2", "c2のidle") },
      { idx: 4, payload: invokePayload("sub-3", "c3", pathToFileURL(c3Full).href) },
    ]);
    writeJsonl(c1Compact, [
      { step_index: 1, type: "PLANNER_RESPONSE", tool_calls: [{ name: "send_message", args: { Recipient: "ses-1", Message: "c1完了" } }] },
      { step_index: 2, type: "GENERIC", status: "DONE", content: "Created At: x\nSent" },
    ]);
    writeJsonl(c3Full, [
      { step_index: 1, type: "PLANNER_RESPONSE", model: "gemini-4-neon", tool_calls: [{ name: "read_file", args: { Path: "/w/z.ts" } }] },
    ]);
    await tick();

    // 2) 次周期で c2 をリンク（キャッシュ済通知で完了）させ、c3 は子 DB 不在のまま c3:step-1-0 を発行させる
    writeDb(parentDb, [{ idx: 5, payload: invokePayload("sub-2", "c2", pathToFileURL(c2Full).href) }]);
    writeJsonl(c2Full, [
      { step_index: 1, type: "PLANNER_RESPONSE", model: "gemini-4-neon", content: "c2の記録" },
    ]);
    await vi.advanceTimersByTimeAsync(500);

    // 3) 後から c3.db と ACP が揃って GENERIC DONE が来る → フォールバックの c3:step-1-0 も未閉じに残らない
    writeDb(db3, [{ idx: 1, payload: plannerPayload(["call_real"]) }, { idx: 2, payload: stepCallPayload("call_real") }]);
    update(s, { sessionUpdate: "tool_call", toolCallId: "c3:call_real", kind: "read", title: "File z.ts", status: "completed", rawInput: { Path: "/w/z.ts" } });
    fs.appendFileSync(c3Full, `${JSON.stringify({ step_index: 2, type: "GENERIC", status: "DONE", content: "Created At: x\nbody" })}\n`);
    await vi.advanceTimersByTimeAsync(500);
  });

  const rec = recorder();
  await geminiProvider({ spawn: agent.spawn, env: { HOME: home } }).run(agyParams({ sandbox: null }), rec.cb, new AbortController().signal);

  // c1（model なし初回完了）は subagent(completed) の後に subagent(running) が逆順発行されない
  const c1Sub = rec.events.filter((e) => e.type === "subagent" && e.task_id === "c1");
  assert.deepEqual(c1Sub.map((e) => e.status), ["completed"]);
  // キャッシュされていた idle と agent_message により c2 も完了（dbReportMessage 優先）
  const c2Sub = rec.events.find((e) => e.type === "subagent" && e.task_id === "c2" && e.status === "completed");
  assert.equal(c2Sub?.summary, "c2のキャッシュ全文");
  // step-1-0 と c3:call_real のどちらも tool_result で閉じられている
  assert.equal(rec.events.some((e) => e.type === "tool_result" && e.tool_use_id === "c3:step-1-0"), true);
  assert.equal(rec.events.some((e) => e.type === "tool_result" && e.tool_use_id === "c3:call_real"), true);
});

test("Antigravity 孫サブエージェント: 孫 idle 完了・孫 ACP 承認・idle 同期の新規孫と end_turn 未閉じ孫を正しく扱う", async () => {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  const home = tempDir();
  const agyDir = path.join(home, ".gemini", "antigravity-cli");
  const parentDb = path.join(agyDir, "conversations", "ses-1.db");
  const full = (cid: string) => path.join(agyDir, "brain", cid, ".system_generated", "logs", "transcript_full.jsonl");
  const cdb = (cid: string) => path.join(agyDir, "conversations", `${cid}.db`);

  const agent = agyAgent();
  onPrompt(agent, async (s) => {
    update(s, { sessionUpdate: "tool_call", toolCallId: "root-g", kind: "other", name: "invoke_subagent", status: "completed", rawInput: { Role: "Child" } });
    writeDb(parentDb, [{ idx: 1, payload: invokePayload("root-g", "p1", pathToFileURL(full("p1")).href) }]);
    await tick();

    // p1 が孫 g1（ACP 承認あり＋idle 完了）を起動し、さらにターン末尾で孫 g2（未閉じ）を起動した状態で p1 が idle になる
    writeDb(cdb("p1"), [{ idx: 1, payload: plannerPayload(["call_g1"]) }, { idx: 2, payload: stepCallPayload("call_g1") }]);
    writeJsonl(full("p1"), [
      { step_index: 1, type: "PLANNER_RESPONSE", model: "gemini-4-neon", tool_calls: [{ name: "invoke_subagent", args: { Role: "GrandPerm", TypeName: "self" } }] },
      { step_index: 2, type: "GENERIC", status: "DONE", content: `Created:\n${JSON.stringify({ conversationId: "g1", logAbsoluteUri: pathToFileURL(full("g1")).href })}` },
    ]);
    await vi.advanceTimersByTimeAsync(500);

    // 孫 g1 が ACP 承認付き Bash を実行し、p1 DB の idle で完了
    const gcCmd = { toolCallId: "g1:call_cmd", kind: "execute", title: "echo gc", rawInput: { CommandLine: "echo gc" } };
    update(s, { sessionUpdate: "tool_call", ...gcCmd, status: "pending" });
    await agyPermission(s, gcCmd);
    update(s, { sessionUpdate: "tool_call_update", toolCallId: "g1:call_cmd", status: "completed", rawOutput: "gc" });
    writeDb(cdb("p1"), [{ idx: 3, payload: idlePayload("g1", "孫idle完了") }]);
    await vi.advanceTimersByTimeAsync(500);

    // end_turn 時の syncChild(..., true) が p1 の末尾から新規孫 g2（未閉じ）を発見し、p1 と一緒に end_turn を迎える
    writeDb(cdb("p1"), [{ idx: 4, payload: plannerPayload(["call_g2"]) }, { idx: 5, payload: stepCallPayload("call_g2") }]);
    fs.appendFileSync(
      full("p1"),
      `${[
        JSON.stringify({ step_index: 4, type: "PLANNER_RESPONSE", model: "gemini-4-neon", tool_calls: [{ name: "invoke_subagent", args: { Role: "LateGrand", TypeName: "self" } }] }),
        JSON.stringify({ step_index: 5, type: "GENERIC", status: "DONE", content: `Created:\n${JSON.stringify({ conversationId: "g2", logAbsoluteUri: pathToFileURL(full("g2")).href })}` }),
      ].join("\n")}\n`,
    );
    writeJsonl(full("g2"), [{ step_index: 1, type: "PLANNER_RESPONSE", model: "gemini-4-neon", content: "末尾孫の作業" }]);
    writeDb(parentDb, [{ idx: 2, payload: idlePayload("p1", "親終了") }]);
  });

  const rec = recorder(() => ({ action: "allow" }));
  await guardedRun(geminiProvider({ spawn: agent.spawn, env: { HOME: home } }), agyParams({ sandbox: null }), rec.cb, new AbortController().signal);

  assert.deepEqual(rec.approvals.map((a) => [a.agentId, a.toolUseId]), [["g1", "g1:call_cmd"]]);
  assert.deepEqual(rec.events.find((e) => e.type === "subagent" && e.task_id === "g1" && e.status === "completed")?.summary, "孫idle完了");
  assert.equal(rec.events.some((e) => e.type === "text" && e.text === "末尾孫の作業" && e.parent === "p1:call_g2"), true);
  assert.equal(rec.events.some((e) => e.type === "tool_result" && e.tool_use_id === "p1:call_g2" && e.parent === "root-g"), true);
});
