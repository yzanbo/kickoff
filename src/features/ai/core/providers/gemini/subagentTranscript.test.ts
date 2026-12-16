// Antigravity の transcript_full.jsonl 優先・増分読み込み・子 DB call_id・親 DB idle/agent_message 解析の単体テスト
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "vitest";
import { tempDir } from "@/foundation/core/testing/tempDir";
import {
  defaultFullTranscriptPath,
  defaultTranscriptPath,
  extractParentSubagentNotice,
  extractStepCallIds,
  parseCreatedSubagentOutput,
  readChildStepCallIds,
  readMaxStepIdx,
  readParentSubagentLinks,
  readParentSubagentNotices,
  resolveTranscriptPath,
} from "./subagentRecords";
import { createTranscriptCursor, readTranscriptDelta, stepTokensOf } from "./subagentTranscript";

const utf8 = (s: string) => new TextEncoder().encode(s);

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

function encodeVarintField(field: number, value: number): Uint8Array {
  const tag = encodeVarint((field << 3) | 0);
  const val = encodeVarint(value);
  return concatBytes(tag, val);
}

function encodeBytesField(field: number, payload: Uint8Array): Uint8Array {
  const tag = encodeVarint((field << 3) | 2);
  const len = encodeVarint(payload.length);
  return concatBytes(tag, len, payload);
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

function buildSystemMessagePayload(opts: {
  stepType?: number;
  summaryLine: string;
  msgType?: string;
  sender?: string;
  body?: string;
  metaBody?: string;
}): Uint8Array {
  const detailParts = [
    ...(opts.sender !== undefined ? [encodeBytesField(3, utf8(opts.sender))] : []),
    ...(opts.body !== undefined ? [encodeBytesField(4, utf8(opts.body))] : []),
  ];
  const msgParts = [
    encodeBytesField(1, utf8(opts.summaryLine)),
    ...(opts.metaBody !== undefined ? [encodeBytesField(2, encodeBytesField(10, encodeBytesField(1, utf8(opts.metaBody))))] : []),
    ...(opts.msgType !== undefined ? [encodeBytesField(3, utf8(opts.msgType))] : []),
    ...(detailParts.length > 0 ? [encodeBytesField(4, concatBytes(...detailParts))] : []),
  ];
  return concatBytes(encodeVarintField(1, opts.stepType ?? 101), encodeBytesField(114, concatBytes(...msgParts)));
}

function writeStepsDb(dbPath: string, rows: { idx: number; payload: Uint8Array }[]): void {
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const db = new DatabaseSync(dbPath);
  try {
    db.exec("CREATE TABLE IF NOT EXISTS steps (idx INTEGER PRIMARY KEY, step_payload BLOB)");
    const stmt = db.prepare("INSERT INTO steps (idx, step_payload) VALUES (?, ?)");
    for (const row of rows) stmt.run(row.idx, row.payload);
  } finally {
    db.close();
  }
}

test("resolveTranscriptPath: transcript_full.jsonl を優先し不在時は transcript.jsonl へフォールバックする", () => {
  const agyDir = tempDir();
  const compact = defaultTranscriptPath(agyDir, "conv-1");
  const full = defaultFullTranscriptPath(agyDir, "conv-1");
  assert.equal(resolveTranscriptPath(agyDir, "conv-1", null), null);

  fs.mkdirSync(path.dirname(compact), { recursive: true });
  fs.writeFileSync(compact, "{}\n");
  assert.equal(resolveTranscriptPath(agyDir, "conv-1", null), compact);

  fs.writeFileSync(full, "{}\n");
  assert.equal(resolveTranscriptPath(agyDir, "conv-1", compact), full);

  // logPath の親フォルダに transcript_full.jsonl がある場合も優先する
  const customDir = path.join(agyDir, "custom");
  const customCompact = path.join(customDir, "transcript.jsonl");
  const customFull = path.join(customDir, "transcript_full.jsonl");
  fs.mkdirSync(customDir, { recursive: true });
  fs.writeFileSync(customCompact, "{}\n");
  fs.writeFileSync(customFull, "{}\n");
  assert.equal(resolveTranscriptPath(agyDir, "conv-other", customCompact), customFull);
});

test("readTranscriptDelta: 増分読み込み・UTF-8 途中書込の非分断・ファイル切替と切り詰めリセット・finalFlush", () => {
  const dir = tempDir();
  const compactPath = path.join(dir, "transcript.jsonl");
  const fullPath = path.join(dir, "transcript_full.jsonl");
  const cursor = createTranscriptCursor();

  const line0 = `${JSON.stringify({ step_index: 0, type: "SYSTEM_MESSAGE", status: "DONE" })}\n`;
  const jpLine = `${JSON.stringify({ step_index: 1, type: "PLANNER_RESPONSE", content: "日本語テスト", input_tokens: 10, output_tokens: 5, cache_read_tokens: 3 })}\n`;
  const jpBytes = Buffer.from(jpLine, "utf8");
  // マルチバイト文字の途中で改行なしの状態まで書かれたケース
  const splitAt = Math.floor(jpBytes.length * 0.6);
  fs.writeFileSync(compactPath, Buffer.concat([Buffer.from(line0, "utf8"), jpBytes.subarray(0, splitAt)]));

  const first = readTranscriptDelta(compactPath, cursor);
  assert.deepEqual(first.map((s) => s.step_index), [0]);

  // finalFlush でも不完全 JSON 末尾行は取り込まずカーソルも進めない
  assert.deepEqual(readTranscriptDelta(compactPath, cursor, { finalFlush: true }), []);

  // 残りのバイトと改行が書き込まれた後に読める
  fs.appendFileSync(compactPath, jpBytes.subarray(splitAt));
  const second = readTranscriptDelta(compactPath, cursor);
  assert.equal(second.length, 1);
  assert.equal(second[0].content, "日本語テスト");
  assert.equal(stepTokensOf(second[0]), 18);
  assert.equal(stepTokensOf(first[0]), null);

  // finalFlush=true なら末尾改行なしの完結 JSON も取り込む
  fs.appendFileSync(compactPath, JSON.stringify({ step_index: 2, type: "GENERIC", status: "DONE", content: "tail" }));
  assert.deepEqual(readTranscriptDelta(compactPath, cursor), []);
  const flushed = readTranscriptDelta(compactPath, cursor, { finalFlush: true });
  assert.deepEqual(flushed.map((s) => [s.step_index, s.content]), [[2, "tail"]]);

  // compact → full へファイル切り替えすると byteOffset がリセットされ先頭から読める
  fs.writeFileSync(fullPath, `${line0}${jpLine}`);
  const switched = readTranscriptDelta(fullPath, cursor);
  assert.deepEqual(switched.map((s) => s.step_index), [0, 1]);

  // ファイルが縮小（トランケート）された場合も先頭から読み直す
  fs.writeFileSync(fullPath, `${JSON.stringify({ step_index: 0, type: "SYSTEM_MESSAGE", content: "reset" })}\n`);
  const truncated = readTranscriptDelta(fullPath, cursor);
  assert.deepEqual(truncated.map((s) => s.content), ["reset"]);
});

test("extractStepCallIds と readChildStepCallIds: 子 DB の f20.f7.f1 と f5.f4.f1 から実 call_id を抽出・増分取得する", () => {
  const dbPath = path.join(tempDir(), "conversations", "child-1.db");
  const plannerPayload = encodeBytesField(
    20,
    concatBytes(
      encodeBytesField(7, concatBytes(encodeBytesField(1, utf8("call_111")), encodeBytesField(2, utf8("read_file")))),
      encodeBytesField(7, concatBytes(encodeBytesField(1, utf8("call_222")), encodeBytesField(2, utf8("edit_file")))),
    ),
  );
  const step1Payload = encodeBytesField(5, encodeBytesField(4, concatBytes(encodeBytesField(1, utf8("call_111")), encodeBytesField(2, utf8("read_file")))));
  const step2Payload = encodeBytesField(5, encodeBytesField(4, concatBytes(encodeBytesField(1, utf8("call_222")), encodeBytesField(2, utf8("edit_file")))));

  assert.deepEqual(extractStepCallIds(plannerPayload), { plannerCallIds: ["call_111", "call_222"], stepCallId: null });
  assert.deepEqual(extractStepCallIds(step1Payload), { plannerCallIds: [], stepCallId: "call_111" });

  writeStepsDb(dbPath, [
    { idx: 1, payload: plannerPayload },
    { idx: 2, payload: step1Payload },
  ]);
  const first = readChildStepCallIds(dbPath, -1);
  assert.deepEqual(first.plannerCalls.get(1), ["call_111", "call_222"]);
  assert.equal(first.stepCallIds.get(2), "call_111");
  assert.equal(first.maxIdx, 2);

  writeStepsDb(dbPath, [{ idx: 3, payload: step2Payload }]);
  const second = readChildStepCallIds(dbPath, first.maxIdx);
  assert.equal(second.plannerCalls.size, 0);
  assert.equal(second.stepCallIds.get(3), "call_222");
  assert.equal(second.maxIdx, 3);
});

test("extractParentSubagentNotice・readParentSubagentNotices・readMaxStepIdx: SYSTEM_MESSAGE のみを誤検知なく抽出する", () => {
  const dbPath = path.join(tempDir(), "conversations", "parent-1.db");
  assert.equal(readMaxStepIdx(dbPath), -1);

  const idlePayload = buildSystemMessagePayload({
    summaryLine: "[Message] timestamp=2026-12-16T00:00:00Z sender=system priority=MESSAGE_PRIORITY_HIGH content=Subagent conv-a has gone idle.",
    sender: "system",
    body: "Subagent conv-a has gone idle. This was the subagent's most recent response: 最終報告です。",
  });
  const idleNoRespPayload = buildSystemMessagePayload({
    summaryLine: "[Message] sender=system content=Subagent conv-b has gone idle.",
    sender: "system",
    body: "Subagent conv-b has gone idle.",
  });
  const msgPayload = buildSystemMessagePayload({
    summaryLine: "[Message] sender=conv-a priority=MESSAGE_PRIORITY_HIGH content=省略プレビュー",
    msgType: "agent_message",
    sender: "conv-a",
    body: "詳細な全文報告。\nsender=system を本文に含むケース。",
  });
  // USER_INPUT(f1=14)・ツール出力(f1=132)・バックグラウンドタスク(/task-)・サーバ再起動 Notice は無視する
  const userInputFake = buildSystemMessagePayload({
    stepType: 14,
    summaryLine: "[Message] sender=system content=Subagent conv-fake has gone idle.",
    sender: "system",
    body: "Subagent conv-fake has gone idle.",
  });
  const taskNotif = buildSystemMessagePayload({
    summaryLine: "[Message] sender=parent-1/task-5 content=done",
    msgType: "task_notification",
    sender: "parent-1/task-5",
    body: "Command exited with code 0",
  });
  const serverRestartNotice = buildSystemMessagePayload({
    summaryLine: "[Message] sender=system content=[Notice] All your subagents and background tasks have been stopped",
    sender: "system",
    body: "[Notice] All your subagents and background tasks have been stopped due to server restart.",
  });

  assert.deepEqual(extractParentSubagentNotice(idlePayload), { kind: "idle", conversationId: "conv-a", response: "最終報告です。" });
  assert.deepEqual(extractParentSubagentNotice(idleNoRespPayload), { kind: "idle", conversationId: "conv-b", response: "" });
  assert.deepEqual(extractParentSubagentNotice(msgPayload), {
    kind: "message",
    conversationId: "conv-a",
    content: "詳細な全文報告。\nsender=system を本文に含むケース。",
  });
  assert.equal(extractParentSubagentNotice(userInputFake), null);
  assert.equal(extractParentSubagentNotice(taskNotif), null);
  assert.equal(extractParentSubagentNotice(serverRestartNotice), null);

  writeStepsDb(dbPath, [
    { idx: 1, payload: userInputFake },
    { idx: 2, payload: msgPayload },
    { idx: 3, payload: taskNotif },
    { idx: 4, payload: idlePayload },
  ]);
  assert.equal(readMaxStepIdx(dbPath), 4);
  const res = readParentSubagentNotices(dbPath, 1);
  assert.equal(res.maxIdx, 4);
  assert.deepEqual(res.notices, [
    { kind: "message", conversationId: "conv-a", content: "詳細な全文報告。\nsender=system を本文に含むケース。" },
    { kind: "idle", conversationId: "conv-a", response: "最終報告です。" },
  ]);
  assert.deepEqual(parseCreatedSubagentOutput('Created:\n{"conversationId":"sub-9","logAbsoluteUri":"file:///tmp/t.jsonl"}'), {
    conversationId: "sub-9",
    logPath: "/tmp/t.jsonl",
  });
});

test("extractParentSubagentNotice と SQLite 読み取り: ANSI 制御文字許容・meta/summary フォールバック・破損 DB 安全化", () => {
  const ansiBody = "結果: \x1b[32mPASS\x1b[0m\x08!";
  const ansiMessage = buildSystemMessagePayload({
    summaryLine: "[Message] sender=conv-ansi content=preview",
    msgType: "agent_message",
    sender: "conv-ansi",
    body: ansiBody,
  });
  const ansiIdle = buildSystemMessagePayload({
    summaryLine: "[Message] sender=system content=idle",
    sender: "system",
    body: `Subagent conv-ansi has gone idle. This was the subagent's most recent response: ${ansiBody}`,
  });
  assert.deepEqual(extractParentSubagentNotice(ansiMessage), { kind: "message", conversationId: "conv-ansi", content: ansiBody });
  assert.deepEqual(extractParentSubagentNotice(ansiIdle), { kind: "idle", conversationId: "conv-ansi", response: ansiBody });

  // detailBytes 不在時は metaBytes [10, 1] や summaryLine（header の sender 含む）にフォールバックし、`/` 付き sender は弾く
  const metaFallback = buildSystemMessagePayload({
    summaryLine: "[Message] timestamp=2026-12-16T00:00:00Z sender=conv-meta priority=MESSAGE_PRIORITY_HIGH content=略",
    msgType: "agent_message",
    metaBody: "meta側の本文\x1b[33m色\x1b[0m",
  });
  const summaryIdleFallback = buildSystemMessagePayload({
    summaryLine: "[Message] sender=system content=Subagent conv-sum has gone idle.",
  });
  const slashHeaderNotice = buildSystemMessagePayload({
    summaryLine: "[Message] sender=parent-1/task-5 content=Task finished",
    msgType: "agent_message",
    metaBody: "task-5 output",
  });
  assert.deepEqual(extractParentSubagentNotice(metaFallback), { kind: "message", conversationId: "conv-meta", content: "meta側の本文\x1b[33m色\x1b[0m" });
  assert.deepEqual(extractParentSubagentNotice(summaryIdleFallback), { kind: "idle", conversationId: "conv-sum", response: "" });
  assert.equal(extractParentSubagentNotice(slashHeaderNotice), null);

  // 破損ファイル・steps 表不在の DB でも例外を出さず安全にフォールバックする
  const dir = tempDir();
  const brokenDb = path.join(dir, "broken.db");
  const noTableDb = path.join(dir, "empty.db");
  fs.writeFileSync(brokenDb, "not a sqlite file", "utf8");
  const db = new DatabaseSync(noTableDb);
  try {
    db.exec("CREATE TABLE other (id INTEGER PRIMARY KEY)");
  } finally {
    db.close();
  }
  for (const badPath of [brokenDb, noTableDb]) {
    assert.equal(readMaxStepIdx(badPath), -1);
    assert.equal(readParentSubagentLinks(badPath, new Set(["sub-1"])).size, 0);
    assert.deepEqual(readParentSubagentNotices(badPath, -1), { notices: [], maxIdx: -1 });
    assert.equal(readChildStepCallIds(badPath, -1).maxIdx, -1);
  }
});
