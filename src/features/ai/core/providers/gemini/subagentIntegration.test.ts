// Antigravity サブエージェント内部ステップ同期・ACP 重複排除・progress 変化通知・SubagentHandback/idle 個別完了の結合テスト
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

function systemNoticePayload(opts: { summary: string; msgType?: string; sender: string; body: string }): Uint8Array {
  const detail = concatBytes(encodeBytesField(3, utf8(opts.sender)), encodeBytesField(4, utf8(opts.body)));
  return concatBytes(
    encodeVarintField(1, 101),
    encodeBytesField(
      114,
      concatBytes(
        encodeBytesField(1, utf8(opts.summary)),
        ...(opts.msgType ? [encodeBytesField(3, utf8(opts.msgType))] : []),
        encodeBytesField(4, detail),
      ),
    ),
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

function appendJsonl(filePath: string, lines: Record<string, unknown>[]): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.appendFileSync(filePath, `${lines.map((l) => JSON.stringify(l)).join("\n")}\n`, "utf8");
}

afterEach(() => vi.useRealTimers());

test("Antigravity サブエージェント: 思考・発言・並列ツール・変化時のみの progress・SubagentHandback 完了（後続 idle 非上書き）を同期する", async () => {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  const home = tempDir();
  const agyDir = path.join(home, ".gemini", "antigravity-cli");
  const parentDb = path.join(agyDir, "conversations", "ses-1.db");
  const childDb = path.join(agyDir, "conversations", "conv-1.db");
  const fullLog = path.join(agyDir, "brain", "conv-1", ".system_generated", "logs", "transcript_full.jsonl");
  const compactLog = path.join(agyDir, "brain", "conv-1", ".system_generated", "logs", "transcript.jsonl");

  const agent = agyAgent();
  onPrompt(agent, async (s) => {
    update(s, { sessionUpdate: "tool_call", toolCallId: "sub-1", kind: "other", name: "invoke_subagent", status: "in_progress", rawInput: { Role: "Worker", TypeName: "general" } });
    writeDb(parentDb, [{ idx: 1, payload: invokePayload("sub-1", "conv-1", pathToFileURL(compactLog).href) }]);
    update(s, { sessionUpdate: "tool_call_update", toolCallId: "sub-1", status: "completed" });
    await tick();

    // 第 1 波: 思考 + 発言 + 並列 3 ツール（read_file・edit_file 単一・write_file）
    writeDb(childDb, [
      { idx: 1, payload: plannerPayload(["c_read", "c_edit", "c_write"]) },
      { idx: 2, payload: stepCallPayload("c_read") },
      { idx: 3, payload: stepCallPayload("c_edit") },
      { idx: 4, payload: stepCallPayload("c_write") },
    ]);
    appendJsonl(fullLog, [
      {
        step_index: 1,
        type: "PLANNER_RESPONSE",
        model: "gemini-4-neon-high",
        thinking: "まず確認する",
        content: "手順を進めます",
        input_tokens: 100,
        output_tokens: 20,
        cache_read_tokens: 5,
        tool_calls: [
          { name: "read_file", args: { Path: "/w/a.ts" } },
          { name: "edit_file", args: { Path: "/w/b.ts", Target: "x", Replacement: "y" } },
          { name: "write_file", args: { Path: "/w/c.ts", Content: "z" } },
        ],
      },
      { step_index: 2, type: "GENERIC", status: "DONE", content: "Created At: x\nCompleted At: y\nfile body" },
      { step_index: 3, type: "GENERIC", status: "DONE", content: "Created At: x\nCompleted At: y\nedited" },
      { step_index: 4, type: "GENERIC", status: "DONE", content: "Created At: x\nCompleted At: y\nwritten" },
    ]);

    await vi.advanceTimersByTimeAsync(500);
    // 無変化でポーリング 1 周期経過しても progress は追加発火しない
    await vi.advanceTimersByTimeAsync(500);

    // 第 2 波: 親宛て send_message（SubagentHandback）と直後の idle 通知
    writeDb(childDb, [
      { idx: 5, payload: plannerPayload(["c_msg"]) },
      { idx: 6, payload: stepCallPayload("c_msg") },
    ]);
    appendJsonl(fullLog, [
      {
        step_index: 5,
        type: "PLANNER_RESPONSE",
        model: "gemini-4-neon-high",
        input_tokens: 150,
        output_tokens: 30,
        cache_read_tokens: 10,
        tool_calls: [{ name: "send_message", args: { Recipient: "ses-1", Message: "詳細な完了報告" } }],
      },
      { step_index: 6, type: "GENERIC", status: "DONE", content: "Created At: x\nSent" },
    ]);
    await vi.advanceTimersByTimeAsync(500);

    // SubagentHandback で既に閉じているため、遅れて届く idle 通知の別文面で上書きされない
    writeDb(parentDb, [
      { idx: 2, payload: systemNoticePayload({ summary: "sender=system", sender: "system", body: "Subagent conv-1 has gone idle. This was the subagent's most recent response: 報告済みです" }) },
    ]);
    await vi.advanceTimersByTimeAsync(500);
  });

  const progress: unknown[] = [];
  const rec = recorder();
  rec.cb.subagentProgress = (info) => progress.push(info);

  await geminiProvider({ spawn: agent.spawn, env: { HOME: home } }).run(agyParams({ sandbox: null }), rec.cb, new AbortController().signal);

  // 思考・発言・ツール・結果が parent="sub-1" 付きで順序どおりに出ている
  const inner = rec.events.filter((e) => e.parent === "sub-1");
  assert.deepEqual(
    inner.map((e) => (e.type === "tool_use" ? [e.type, e.id, e.name] : e.type === "tool_result" ? [e.type, e.tool_use_id, e.content] : [e.type, e.text])),
    [
      ["thinking", "まず確認する"],
      ["text", "手順を進めます"],
      ["tool_use", "conv-1:c_read", "Read"],
      ["tool_use", "conv-1:c_edit", "Edit"],
      ["tool_use", "conv-1:c_write", "Write"],
      ["tool_result", "conv-1:c_read", "file body"],
      ["tool_result", "conv-1:c_edit", "edited"],
      ["tool_result", "conv-1:c_write", "written"],
      ["tool_use", "conv-1:c_msg", "SubagentHandback"],
      ["tool_result", "conv-1:c_msg", "Sent"],
    ],
  );
  // 無変化ポーリングでは呼ばれないため、第 1 波の 1 回だけ subagentProgress が発火している（第 2 波は即 completed）
  assert.equal(progress.length, 1);
  assert.deepEqual(progress[0], {
    task_id: "conv-1",
    tool_use_id: "sub-1",
    description: "Worker",
    subagent_type: "general",
    model: "gemini-4-neon",
    status: "running",
    tool_uses: 3,
    tokens: 125,
    last_tool: "Write",
  });
  // completed 通知と親の tool_result は 1 回ずつ・上書きなし
  const completedSub = rec.events.filter((e) => e.type === "subagent" && e.status === "completed");
  assert.deepEqual(completedSub, [
    {
      type: "subagent",
      task_id: "conv-1",
      tool_use_id: "sub-1",
      description: "Worker",
      subagent_type: "general",
      model: "gemini-4-neon",
      status: "completed",
      tool_uses: 4,
      tokens: 190,
      summary: "詳細な完了報告",
    },
  ]);
  const parentResults = rec.events.filter((e) => e.type === "tool_result" && e.tool_use_id === "sub-1");
  assert.deepEqual(parentResults, [{ type: "tool_result", tool_use_id: "sub-1", content: "詳細な完了報告", is_error: false }]);
});

test("Antigravity サブエージェント: ACP 承認付きツール（tool_call 先着/後着）とローカル記録が重複せず変更カードも二重計上されない", async () => {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  const home = tempDir();
  const agyDir = path.join(home, ".gemini", "antigravity-cli");
  const parentDb = path.join(agyDir, "conversations", "ses-1.db");
  const childDb = path.join(agyDir, "conversations", "conv-2.db");
  const fullLog = path.join(agyDir, "brain", "conv-2", ".system_generated", "logs", "transcript_full.jsonl");

  const agent = agyAgent();
  onPrompt(agent, async (s) => {
    update(s, { sessionUpdate: "tool_call", toolCallId: "sub-2", kind: "other", name: "invoke_subagent", status: "completed", rawInput: { Role: "Editor" } });
    writeDb(parentDb, [{ idx: 1, payload: invokePayload("sub-2", "conv-2", pathToFileURL(fullLog).href) }]);
    await tick();

    // 1) ACP 側が先に tool_call + request_permission + completed で編集を流す
    const editCall = {
      toolCallId: "conv-2:call_acp_first",
      kind: "edit",
      title: "Edit f.ts",
      rawInput: { TargetFile: "/w/f.ts" },
      content: [{ type: "diff", path: "/w/f.ts", oldText: "a", newText: "b" }],
    };
    update(s, { sessionUpdate: "tool_call", ...editCall, status: "pending" });
    await agyPermission(s, editCall);
    update(s, { sessionUpdate: "tool_call_update", toolCallId: "conv-2:call_acp_first", status: "completed", rawOutput: "ok" });

    // 2) ローカル側が先に Bash を発行・承認待ちし、その後 ACP が来て完了させる
    writeDb(childDb, [
      { idx: 1, payload: plannerPayload(["call_acp_first", "call_local_first"]) },
      { idx: 2, payload: stepCallPayload("call_acp_first") },
      { idx: 3, payload: stepCallPayload("call_local_first") },
    ]);
    appendJsonl(fullLog, [
      {
        step_index: 1,
        type: "PLANNER_RESPONSE",
        model: "gemini-4-neon",
        tool_calls: [
          { name: "edit_file", args: { Path: "/w/f.ts", Target: "a", Replacement: "b" } },
          { name: "run_command", args: { CommandLine: "echo hi" } },
        ],
      },
      { step_index: 2, type: "GENERIC", status: "DONE", content: "Created At: x\nok" },
    ]);
    await vi.advanceTimersByTimeAsync(500);

    // 後から ACP 側で call_local_first の通知・承認・完了が来る
    const bashCall = { toolCallId: "conv-2:call_local_first", kind: "execute", title: "echo hi", rawInput: { CommandLine: "echo hi" } };
    update(s, { sessionUpdate: "tool_call", ...bashCall, status: "pending" });
    await agyPermission(s, bashCall);
    update(s, { sessionUpdate: "tool_call_update", toolCallId: "conv-2:call_local_first", status: "completed", rawOutput: "hi" });
    appendJsonl(fullLog, [{ step_index: 3, type: "GENERIC", status: "DONE", content: "Created At: x\nhi" }]);
    await vi.advanceTimersByTimeAsync(500);
  });

  const rec = recorder(() => ({ action: "allow" }));
  await guardedRun(geminiProvider({ spawn: agent.spawn, env: { HOME: home } }), agyParams({ sandbox: null }), rec.cb, new AbortController().signal);

  // Edit も Bash もそれぞれ tool_use 1 回・tool_result 1 回のみ
  assert.equal(rec.events.filter((e) => e.type === "tool_use" && e.id === "conv-2:call_acp_first").length, 1);
  assert.equal(rec.events.filter((e) => e.type === "tool_result" && e.tool_use_id === "conv-2:call_acp_first").length, 1);
  assert.equal(rec.events.filter((e) => e.type === "tool_use" && e.id === "conv-2:call_local_first").length, 1);
  assert.equal(rec.events.filter((e) => e.type === "tool_result" && e.tool_use_id === "conv-2:call_local_first").length, 1);
  assert.equal(rec.events.filter((e) => e.type === "tool_use" && e.name === "Edit").length, 1);
  assert.equal(rec.approvals.length, 2);
  assert.deepEqual(rec.approvals.map((a) => a.agentId), ["conv-2", "conv-2"]);
});

test("Antigravity サブエージェント: RUNNING 継続＋途中ツールなし返答で誤完了せず、並行個別完了と transcript.jsonl 切り詰め時の親 DB 報告補完が動く", async () => {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  const home = tempDir();
  const agyDir = path.join(home, ".gemini", "antigravity-cli");
  const parentDb = path.join(agyDir, "conversations", "ses-1.db");
  const compactA = path.join(agyDir, "brain", "conv-a", ".system_generated", "logs", "transcript.jsonl");
  const fullB = path.join(agyDir, "brain", "conv-b", ".system_generated", "logs", "transcript_full.jsonl");
  const dbA = path.join(agyDir, "conversations", "conv-a.db");

  const agent = agyAgent();
  onPrompt(agent, async (s) => {
    update(s, { sessionUpdate: "tool_call", toolCallId: "sub-a", kind: "other", name: "invoke_subagent", status: "completed", rawInput: { Role: "Fast" } });
    update(s, { sessionUpdate: "tool_call", toolCallId: "sub-b", kind: "other", name: "invoke_subagent", status: "completed", rawInput: { Role: "BgWait" } });
    writeDb(parentDb, [
      { idx: 1, payload: invokePayload("sub-a", "conv-a", pathToFileURL(compactA).href) },
      { idx: 2, payload: invokePayload("sub-b", "conv-b", pathToFileURL(fullB).href) },
    ]);
    await tick();

    // 第 1 周期: conv-a は省略形式 transcript.jsonl の send_message だけ先着し親 DB agent_message は未着
    writeDb(dbA, [
      { idx: 1, payload: plannerPayload(["c_send"]) },
      { idx: 2, payload: stepCallPayload("c_send") },
    ]);
    appendJsonl(compactA, [
      { step_index: 1, type: "PLANNER_RESPONSE", model: "gemini-4-neon", truncated_fields: ["tool_calls"], tool_calls: [{ name: "send_message", args: { Recipient: '"ses-1"', Message: '"省略...' } }] },
    ]);

    // conv-b は裏タスク起動（GENERIC RUNNING に起動通知本文あり）＋ツールなし PLANNER_RESPONSE でも完了せず維持される
    appendJsonl(fullB, [
      { step_index: 1, type: "PLANNER_RESPONSE", model: "gemini-4-neon", tool_calls: [{ name: "run_command", args: { CommandLine: "sleep 10" } }] },
      { step_index: 2, type: "GENERIC", status: "RUNNING", content: "Created At: x\nTool is running as a background task with task id: conv-b/task-2" },
      { step_index: 3, type: "PLANNER_RESPONSE", model: "gemini-4-neon", content: "待機中です" },
    ]);
    await vi.advanceTimersByTimeAsync(500);
    assert.equal(seenHandbackAfterCycle1(), false, "親 DB agent_message 未着の 1 周期目は切り詰め文面の SubagentHandback を出さない");

    // 第 2 周期: 親 DB の agent_message 全文と conv-a の GENERIC DONE が揃う
    writeDb(parentDb, [
      { idx: 3, payload: systemNoticePayload({ summary: "sender=conv-a", msgType: "agent_message", sender: "conv-a", body: "親DBから補完した報告全文" }) },
    ]);
    appendJsonl(compactA, [{ step_index: 2, type: "GENERIC", status: "DONE", content: "Created At: x\nSent" }]);
    await vi.advanceTimersByTimeAsync(500);
    // conv-a だけ先に完了し、conv-b は未完了（タイマーは継続）
    assert.equal(vi.getTimerCount(), 1);

    // 後続の SYSTEM_MESSAGE 完了後に idle 通知が到着
    appendJsonl(fullB, [
      { step_index: 4, type: "SYSTEM_MESSAGE", status: "DONE", content: "Task finished" },
    ]);
    writeDb(parentDb, [
      { idx: 4, payload: systemNoticePayload({ summary: "sender=system", sender: "system", body: "Subagent conv-b has gone idle. This was the subagent's most recent response: 背景完了" }) },
    ]);
    await vi.advanceTimersByTimeAsync(500);
    assert.equal(vi.getTimerCount(), 0);
  });

  const rec = recorder();
  const seenHandbackAfterCycle1 = () => rec.events.some((e) => e.type === "tool_use" && e.name === "SubagentHandback");
  await geminiProvider({ spawn: agent.spawn, env: { HOME: home } }).run(agyParams({ sandbox: null }), rec.cb, new AbortController().signal);

  const subCompleted = rec.events.filter((e) => e.type === "subagent" && e.status === "completed");
  assert.deepEqual(
    subCompleted.map((e) => [e.task_id, e.summary]),
    [
      ["conv-a", "親DBから補完した報告全文"],
      ["conv-b", "背景完了"],
    ],
  );
  // 省略形式 transcript の切り詰め時でも SubagentHandback の input.message が親 DB の全文で補完されている
  assert.deepEqual(
    rec.events.find((e) => e.type === "tool_use" && e.name === "SubagentHandback" && e.parent === "sub-a")?.input,
    { message: "親DBから補完した報告全文" },
  );
  // conv-b の裏タスク起動（GENERIC RUNNING 本文あり）が非エラーの tool_result として閉じている
  const bgResults = rec.events.filter((e) => e.type === "tool_result" && e.parent === "sub-b");
  assert.deepEqual(bgResults.map((r) => [r.is_error, r.content]), [[false, "Tool is running as a background task with task id: conv-b/task-2"]]);
});
