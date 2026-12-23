// API のテスト: 止めたあとの続きが済むまで、録音のノートのチャットに送った指示を待たせる（済んでも失敗しても送る・録音中とほかのノートは待たせない）
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import type { MeetingRecordingPlace } from "@shared/meetingRecording/types";
import { eventsOf, liveOf } from "@/features/chat/core/testing";
import { setup, until } from "@/app/core/testing/testServer";
import { emitSegment, getRecording, startRecording, type Setup } from "@/features/meetingRecording/testing/recordingSteps";
import { testRecorderState } from "./testing";

const noteChat = async (s: Setup, notePath: string, text: string, projectId = s.project.id) => {
  const made = await s.api("POST /api/projects/:projectId/note/chat", { params: { projectId }, body: { path: notePath, text } });
  assert.equal(made.status, 201, JSON.stringify(made.body));
  return made.body.id;
};
/** AI に渡った（記録に発言が残った）指示 */
const sentTexts = async (s: Setup, chatId: number) => (await eventsOf(s, chatId)).flatMap((e) => (e.type === "user" ? [e.data.text] : []));

/** 録り始める。stop で止めて話者の分析の途中で待たせ、finish で分析を済ませる */
async function recordingToAnalyze(s: Setup, place?: MeetingRecordingPlace) {
  let finish = () => {};
  s.meetingRecordingFake.diarizeUntil = new Promise((resolve) => (finish = resolve));
  const at = await startRecording(s, {}, place);
  const stop = () => {
    fs.writeFileSync(path.join(at.dir, "audio.m4a"), "m4a");
    s.meetingRecordingFake.emit({ type: "stopped", state: testRecorderState({ id: at.id, dir: at.dir, state: "stopped", audio: "audio.m4a", elapsed_ms: 30_000 }) });
    return until(async () => (await getRecording(s, at.recording.id)).state === "diarizing");
  };
  return { id: at.recording.id, note: at.recording.note_path, stop, finish: () => finish() };
}

test("分析の間に送った指示は送信待ちに入り、分析が済んだら送った順に始める。録音中の指示とほかのノートのチャットは待たない", async () => {
  const s = setup({ features: ["meetingRecording", "settings", "chat"] });
  const at = await recordingToAnalyze(s);
  const chatId = await noteChat(s, at.note, "録音中の質問");
  await until(async () => (await sentTexts(s, chatId)).length === 1 && (await liveOf(s, chatId)).phase === "idle");
  await at.stop();
  const send = (text: string) => s.api("POST /api/chats/:chatId/messages", { params: { chatId }, body: { text } });
  assert.equal((await send("まとめて")).status, 200);
  assert.equal((await send("担当も書いて")).status, 200);
  const held = (await liveOf(s, chatId)).queue;
  assert.deepEqual([held.waiting, held.note_wait, held.messages.map((m) => m.text)], ["note", "話者の分析が終わったら", ["まとめて", "担当も書いて"]]);
  await s.api("POST /api/projects/:projectId/notes", { params: { projectId: s.project.id }, body: { path: "別.md", content: "x" } });
  const other = await noteChat(s, "別.md", "要約");
  await until(async () => (await sentTexts(s, other)).length === 1);
  assert.deepEqual(await sentTexts(s, chatId), ["録音中の質問"]);
  at.finish();
  await until(async () => (await sentTexts(s, chatId)).length === 3 && (await liveOf(s, chatId)).phase === "idle");
  assert.deepEqual(await sentTexts(s, chatId), ["録音中の質問", "まとめて", "担当も書いて"]);
  const after = (await liveOf(s, chatId)).queue;
  assert.deepEqual([after.waiting, after.note_wait], [null, null]);
});

test("分析の間に作ったノートのチャットの最初の指示も待ち、分析に失敗しても始める。先に頼んで見終えていても、失敗は知らせ直す", async () => {
  const s = setup({ features: ["meetingRecording", "settings", "chat"] });
  s.meetingRecordingFake.diarizeError = "モデルを読めません";
  const at = await recordingToAnalyze(s);
  await at.stop();
  const chatId = await noteChat(s, at.note, "まとめて");
  assert.deepEqual([(await liveOf(s, chatId)).queue.waiting, await sentTexts(s, chatId)], ["note", []]);
  // 画面は「AI でまとめる」を押したときに見終えたことにする
  assert.equal((await s.api("POST /api/meeting-recordings/:recordingId/seen", { params: { recordingId: at.id } })).status, 204);
  at.finish();
  await until(async () => (await sentTexts(s, chatId)).length === 1 && (await liveOf(s, chatId)).phase === "idle");
  const failed = await getRecording(s, at.id);
  assert.deepEqual([failed.state, failed.result_seen], ["no_speakers", false]);
});

test("音声をまとめている間も待ち、音声を置けなくても始める", async () => {
  const s = setup({ features: ["meetingRecording", "settings", "chat"] });
  let finish = () => {};
  s.meetingRecordingFake.mergeUntil = new Promise((resolve) => (finish = resolve));
  const at = await startRecording(s);
  emitSegment(s, at, 1, false);
  await until(async () => (await getRecording(s, at.recording.id)).untranscribed === 1);
  // まとめずに止まり、まとめた音声のファイルもできない
  s.meetingRecordingFake.emit({ type: "stopped", state: testRecorderState({ id: at.id, dir: at.dir, state: "stopped", stop_reason: "sleep", elapsed_ms: 30_000 }) });
  await until(() => s.meetingRecordingFake.merged.length === 1);
  const chatId = await noteChat(s, at.recording.note_path, "まとめて");
  assert.deepEqual([(await liveOf(s, chatId)).queue.waiting, await sentTexts(s, chatId)], ["note", []]);
  finish();
  await until(async () => (await sentTexts(s, chatId)).length === 1 && (await liveOf(s, chatId)).phase === "idle");
  const failed = await getRecording(s, at.recording.id);
  assert.equal(failed.state, "no_speakers");
  assert.match(failed.error ?? "", /^音声を置けませんでした/);
  // 起こせなかった所があっても、切り出す音声がないので起こし直せない
  const again = await s.api("POST /api/meeting-recordings/:recordingId/retranscribe", { params: { recordingId: at.recording.id } });
  assert.deepEqual([again.status, again.body], [409, { error: "この録音の音声が残っていないので、起こし直せません" }]);
});

test("共通のノートの録音でも、分析が済むまで待つ", async () => {
  const s = setup({ features: ["meetingRecording", "settings", "chat", "notes"] });
  await s.notes.syncCommon();
  const common = s.store.projects.list().find((p) => p.kind === "common")!;
  const at = await recordingToAnalyze(s, { kind: "common" });
  await at.stop();
  const chatId = await noteChat(s, at.note, "まとめて", common.id);
  assert.deepEqual([(await liveOf(s, chatId)).queue.waiting, await sentTexts(s, chatId)], ["note", []]);
  at.finish();
  await until(async () => (await sentTexts(s, chatId)).length === 1 && (await liveOf(s, chatId)).phase === "idle");
});

test("分析の間の巻き戻し: 書き直した発言も待つ。会話を写している間に送った指示は消えず、書き直した発言の後ろに並ぶ", async () => {
  const s = setup({ features: ["meetingRecording", "settings", "chat"] });
  const at = await recordingToAnalyze(s);
  const chatId = await noteChat(s, at.note, "1 つ目");
  const idle = (sent: number) => until(async () => (await sentTexts(s, chatId)).length === sent && (await liveOf(s, chatId)).phase === "idle");
  const send = (text: string) => s.api("POST /api/chats/:chatId/messages", { params: { chatId }, body: { text, when: "now" } });
  await idle(1);
  await send("2 つ目");
  await idle(2);
  await at.stop();
  await send("巻き戻す前からの指示");
  const target = (await eventsOf(s, chatId)).filter((e) => e.type === "user")[1];
  const release = s.provider.holdFork();
  const rewinding = s.api("POST /api/chats/:chatId/rewind", { params: { chatId }, body: { event_id: target.id, text: "2 つ目を書き直し" } });
  await until(() => s.provider.forks.length === 1);
  await send("写している間の指示");
  release();
  assert.equal((await rewinding).status, 200);
  const held = (await liveOf(s, chatId)).queue;
  assert.deepEqual([held.waiting, held.messages.map((m) => m.text)], ["note", ["2 つ目を書き直し", "写している間の指示"]]);
  at.finish();
  await idle(3);
  assert.deepEqual(await sentTexts(s, chatId), ["1 つ目", "2 つ目を書き直し", "写している間の指示"]);
});
