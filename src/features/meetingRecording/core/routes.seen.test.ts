// API のテスト: 済んだことの知らせを見終えたか（閉じる・名前を付ける・分け直し）と、止めたあとの続きの様子（続きの途中の一覧・分析を始めた時刻）
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import { setup, until } from "@/app/core/testing/testServer";
import { emitSegment, getRecording, readNote, startRecording, stopWith, type Setup } from "@/features/meetingRecording/testing/recordingSteps";
import { testRecorderState } from "./testing";

const seenOf = async (s: Setup, ...ids: number[]) => Promise.all(ids.map(async (id) => (await getRecording(s, id)).result_seen));
const markSeen = async (s: Setup, recordingId: number) => assert.equal((await s.api("POST /api/meeting-recordings/:recordingId/seen", { params: { recordingId } })).status, 204);

test("見終えたか: 新しい録音は見ていない。どれか 1 つを見終えると、続きを録ったノートの録音すべてに付き、変わった録音だけを配る", async () => {
  const s = setup({ features: ["meetingRecording", "settings"] });
  const first = await startRecording(s);
  await stopWith(s, { ...first, recordingId: first.recording.id }, "sleep");
  const next = await s.api("POST /api/meeting-recordings/:recordingId/continuation", { params: { recordingId: first.recording.id } });
  assert.equal(next.status, 201, JSON.stringify(next.body));
  const ids = [first.recording.id, next.body.id];
  assert.deepEqual(await seenOf(s, ...ids), [false, false]);
  const published: number[] = [];
  s.k.bus.subscribe((e) => {
    if (e.type === "meeting_recording") published.push(e.recording.id);
  });
  await markSeen(s, next.body.id);
  assert.deepEqual(await seenOf(s, ...ids), [true, true]);
  await markSeen(s, first.recording.id);
  assert.deepEqual(published, ids);
});

test("名前を付けると見終えたことになる。人が頼んだ分け直しは済んでも知らせず、失敗したら知らせる", async () => {
  const s = setup({ features: ["meetingRecording", "settings"] });
  s.meetingRecordingFake.turns = { 0: [{ startMs: 0, endMs: 1200, speaker: 0 }], 1: [] };
  const at = await startRecording(s);
  emitSegment(s, at, 1);
  await until(async () => (await readNote(s, at.recording.note_path)).includes("時刻付きの文"));
  const params = { recordingId: at.recording.id };
  await stopWith(s, { ...at, ...params }, null);
  assert.deepEqual((await getRecording(s, params.recordingId)).speakers?.labels, ["話者 1"]);
  assert.deepEqual(await seenOf(s, params.recordingId), [false]);
  const names = await s.api("PUT /api/meeting-recordings/:recordingId/speakers", { params, body: { names: { "話者 1": "山田" } } });
  assert.equal(names.status, 200, JSON.stringify(names.body));
  assert.deepEqual(await seenOf(s, params.recordingId), [true]);
  const redo = async () => {
    const before = s.meetingRecordingFake.diarized.length;
    assert.equal((await s.api("POST /api/meeting-recordings/:recordingId/diarize", { params, body: { counts: { mic: null, app: null } } })).status, 202);
    await until(async () => s.meetingRecordingFake.diarized.length > before && (await getRecording(s, params.recordingId)).state !== "diarizing");
  };
  await redo();
  assert.deepEqual(await seenOf(s, params.recordingId), [true]);
  s.meetingRecordingFake.diarizeError = "モデルを読めません";
  await redo();
  const failed = await getRecording(s, params.recordingId);
  assert.deepEqual([failed.state, failed.result_seen], ["no_speakers", false]);
});

test("止めたあとの続きの様子: 分析の間は状態の after_stop に入り、始めた時刻が付く。済んだら外れて、時刻もなくなる", async () => {
  const s = setup({ features: ["meetingRecording", "settings"] });
  let finish = () => {};
  s.meetingRecordingFake.diarizeUntil = new Promise((resolve) => (finish = resolve));
  const at = await startRecording(s);
  const status = async () => (await s.api("GET /api/meeting-recording")).body;
  assert.deepEqual([(await status()).current?.id, (await status()).after_stop], [at.recording.id, []]);
  fs.writeFileSync(path.join(at.dir, "audio.m4a"), "m4a");
  s.meetingRecordingFake.emit({ type: "stopped", state: testRecorderState({ id: at.id, dir: at.dir, state: "stopped", audio: "audio.m4a", elapsed_ms: 30_000 }) });
  await until(async () => (await getRecording(s, at.recording.id)).diarizing_since !== null);
  const working = await status();
  assert.equal(working.current, null);
  assert.deepEqual(working.after_stop.map((r) => [r.id, r.state]), [[at.recording.id, "diarizing"]]);
  assert.ok(!Number.isNaN(Date.parse(working.after_stop[0].diarizing_since ?? "")));
  finish();
  await until(async () => (await getRecording(s, at.recording.id)).state === "done");
  assert.deepEqual([(await status()).after_stop, (await getRecording(s, at.recording.id)).diarizing_since], [[], null]);
});
