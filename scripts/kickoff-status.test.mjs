// Kickoff の様子（kickoff-status.mjs）: /api/status の会議の録音中か・消している途中の数を読む・止める文
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import os from "node:os";
import path from "node:path";
import { onTestFinished, test } from "vitest";
import { meetingRecordingMessage, meetingRecordingOf, runningChatsOf, workBeforeQuitMessage, workBeforeQuitOf } from "./kickoff-status.mjs";

/** /api/status に body を返す偽の Kickoff（token を置いた保存先とポート）。終わったら閉じる */
async function fakeKickoff(body) {
  const dir = mkdtempSync(path.join(os.tmpdir(), "kickoff-status-"));
  writeFileSync(path.join(dir, "token"), "t");
  const server = createServer((req, res) => {
    const ok = req.url === "/api/status" && req.headers.authorization === "Bearer t";
    res.writeHead(ok ? 200 : 401, { "content-type": "application/json" });
    res.end(ok ? body : "{}");
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  onTestFinished(() => new Promise((resolve) => server.close(resolve)));
  const address = server.address();
  return { label: "製品版", dir, port: typeof address === "object" && address ? address.port : 0 };
}

test("meetingRecordingOf: 録音中なら true。録音中でない・欄がない（前の版）・読めない・動いていないときは false", async () => {
  assert.equal(await meetingRecordingOf(await fakeKickoff(JSON.stringify({ agents: { running: 0 }, meeting_recording: true }))), true);
  assert.equal(await meetingRecordingOf(await fakeKickoff(JSON.stringify({ agents: { running: 0 }, meeting_recording: false }))), false);
  assert.equal(await meetingRecordingOf(await fakeKickoff(JSON.stringify({ agents: { running: 0 } }))), false);
  assert.equal(await meetingRecordingOf(await fakeKickoff("not json")), false);
  assert.equal(await meetingRecordingOf({ label: "製品版", dir: mkdtempSync(path.join(os.tmpdir(), "kickoff-status-")), port: 1 }), false);
});

test("runningChatsOf: 会議の録音の欄を足しても、作業中の数の読み方は今までと同じ（読めなければ null・動いていなければ 0）", async () => {
  assert.equal(await runningChatsOf(await fakeKickoff(JSON.stringify({ agents: { running: 2 }, meeting_recording: true }))), 2);
  assert.equal(await runningChatsOf(await fakeKickoff("not json")), null);
  assert.equal(await runningChatsOf({ label: "製品版", dir: mkdtempSync(path.join(os.tmpdir(), "kickoff-status-")), port: 1 }), 0);
});

test("workBeforeQuitOf: 消している途中の数。欄がない（前の版）・読めない・動いていないときは 0。残っていれば止める文", async () => {
  assert.equal(await workBeforeQuitOf(await fakeKickoff(JSON.stringify({ agents: { running: 0 }, work_before_quit: 3 }))), 3);
  assert.equal(await workBeforeQuitOf(await fakeKickoff(JSON.stringify({ agents: { running: 0 } }))), 0);
  assert.equal(await workBeforeQuitOf(await fakeKickoff("not json")), 0);
  assert.equal(await workBeforeQuitOf({ label: "製品版", dir: mkdtempSync(path.join(os.tmpdir(), "kickoff-status-")), port: 1 }), 0);
  assert.equal(workBeforeQuitMessage(0), null);
  assert.match(workBeforeQuitMessage(3), /残り 3 件/);
});

test("meetingRecordingMessage: 録音中なら止める文（メニューバーで停止してから）、そうでなければ null", () => {
  assert.equal(meetingRecordingMessage(false), null);
  assert.equal(meetingRecordingMessage(true), "会議の録音中です。Kickoff のメニューバー（Kickoff がいなければ会議の録音の項目）で停止してから実行してください");
});
