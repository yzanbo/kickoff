// API のテスト: 録音のノートのチャットに預かった指示を、いつ始めるか（守りを外し終えてから・起こし直しのあと・続きをあきらめたとき・起動し直したとき）
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test, vi } from "vitest";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { liveOf } from "@/features/chat/core/testing";
import { testFakes } from "@/app/core/testing/testEnv";
import { setup, until } from "@/app/core/testing/testServer";
import { emitSegment, getRecording, noteChat, recordingToAnalyze, sentTexts, startRecording, stopWith, type Setup } from "@/features/meetingRecording/testing/recordingSteps";

const FEATURES = ["meetingRecording", "settings", "chat"] as const;
const waitingOf = async (s: Setup, chatId: number) => {
  const { waiting, note_wait } = (await liveOf(s, chatId)).queue;
  return [waiting, note_wait, await sentTexts(s, chatId)];
};
const startedOnce = (s: Setup, chatId: number) => until(async () => (await sentTexts(s, chatId)).length === 1 && (await liveOf(s, chatId)).phase === "idle");

test("分析が済んでも、書き込みの守りを引き直し終えるまでは始めない（始めた AI の書き込みが、済んだ録音の守りで断られないように）", async () => {
  const s = setup({ features: [...FEATURES] });
  const at = await recordingToAnalyze(s);
  await at.stop();
  const chatId = await noteChat(s, at.note, "まとめて");
  // ほかの録音が続いていると、守りの引き直しはそのノートの場所を調べるので、そこで待たせる
  await startRecording(s);
  let release = () => {};
  const released = new Promise<void>((resolve) => (release = resolve));
  const real = s.notes.areaFiles.dir.bind(s.notes.areaFiles);
  let asked = 0;
  const dir = vi.spyOn(s.notes.areaFiles, "dir").mockImplementation(async (...args) => {
    asked++;
    await released;
    return real(...args);
  });
  at.finish();
  await until(async () => asked > 0 && (await getRecording(s, at.id)).state === "done");
  assert.deepEqual([(await liveOf(s, chatId)).queue.messages.map((m) => m.text), await sentTexts(s, chatId)], [["まとめて"], []]);
  release();
  await startedOnce(s, chatId);
  dir.mockRestore();
});

test("文字の起こし直しの間に送った指示も待ち、済んだら始める", async () => {
  const s = setup({ features: [...FEATURES] });
  const at = await startRecording(s);
  const recordingId = at.recording.id;
  emitSegment(s, at, 1, false);
  await until(async () => (await getRecording(s, recordingId)).untranscribed === 1);
  await stopWith(s, { ...at, recordingId }, "user");
  let finish = () => {};
  s.meetingRecordingFake.extractUntil = new Promise((resolve) => (finish = resolve));
  assert.equal((await s.api("POST /api/meeting-recordings/:recordingId/retranscribe", { params: { recordingId } })).status, 202);
  const chatId = await noteChat(s, at.recording.note_path, "まとめて");
  assert.deepEqual(await waitingOf(s, chatId), ["note", "文字の起こし直しが終わったら", []]);
  finish();
  await startedOnce(s, chatId);
  assert.deepEqual([(await getRecording(s, recordingId)).untranscribed, await waitingOf(s, chatId)], [0, [null, null, ["まとめて"]]]);
});

test("起動したときに録音の続きをあきらめたら、預かっていた指示を始める", async () => {
  const s = setup({ features: [...FEATURES] });
  const at = await startRecording(s);
  const recordingId = at.recording.id;
  s.k.db.prepare("UPDATE meeting_recordings SET state = 'processing' WHERE id = ?").run(recordingId);
  const chatId = await noteChat(s, at.recording.note_path, "まとめて");
  assert.deepEqual(await waitingOf(s, chatId), ["note", "話者の分析が終わったら", []]);
  // 読めない形の記録（新しい Kickoff が書いたもの）は、続きを扱えない
  fs.writeFileSync(path.join(at.dir, "recorder.json"), JSON.stringify({ format: 99 }));
  s.startFeature("meetingRecording");
  await startedOnce(s, chatId);
  assert.equal((await getRecording(s, recordingId)).state, "failed");
});

test("待っている間に起動し直したら、確かめで「送る」を選んでも、分析が済むまで始めない", async () => {
  const dataDir = tempDir();
  const opts = { features: [...FEATURES], fakes: testFakes(dataDir), dataDir, dbFile: path.join(tempDir(), "kickoff.db") };
  const first = setup(opts);
  const at = await recordingToAnalyze(first);
  await at.stop();
  const chatId = await noteChat(first, at.note, "まとめて");
  first.runner.shutdown();
  // 前の起動の分析は済ませない（プロセスごと終わったのと同じ）。起動し直したあとの分析は、別に待たせる
  let finish = () => {};
  first.meetingRecordingFake.diarizeUntil = new Promise((resolve) => (finish = resolve));
  const next = setup(opts);
  next.startFeature("meetingRecording");
  assert.deepEqual(next.runner.restartResumes().map((r) => [r.chat_id, r.queued]), [[chatId, true]]);
  await next.runner.resolveRestartResumes([{ chatId, action: "send" }]);
  assert.deepEqual(await waitingOf(next, chatId), ["note", "話者の分析が終わったら", []]);
  finish();
  await startedOnce(next, chatId);
  assert.equal((await getRecording(next, at.id)).state, "done");
});
