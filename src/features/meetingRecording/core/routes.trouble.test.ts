// API のテスト: 会議の録音がうまくいかないとき（止め忘れ・会議の終わりの問い・知らせと出し直し・止まった理由・続きを録る・落ちたあとの録り直し・
// 古い記録・起こし直す・人の移動とゴミ箱を断る・許可の設定を開く。共通の準備は testing/testServer.ts と testing/recordingSteps.ts）
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test, vi } from "vitest";
import { MEETING_RECORDING_DATA_FOLDER } from "@shared/meetingRecording/types";
import { setup, until } from "@/app/core/testing/testServer";
import { emitSegment, getRecording, ofNote, readNote, startRecording, stopWith } from "@/features/meetingRecording/testing/recordingSteps";
import { testRecorderState } from "./testing";

test("止め忘れ・会議の終わりの問いと知らせ: 上の行に出し、Mac の通知は 1 つにつき 1 回。Kickoff がいない間に出た分は、つないだときに出し直す", async () => {
  const s = setup({ features: ["meetingRecording", "settings"] });
  // つなぐ前（Kickoff がいない間）に出ていた知らせ
  const early = { id: "n1", kind: "mic_switched", at_ms: 1000, detail: "AirPods" };
  const { recording, id } = await startRecording(s, { notices: [early] });
  await until(() => s.meetingRecordingFake.notices.some((n) => n.body.includes("AirPods")));
  s.meetingRecordingFake.emit({ type: "question", question: { id: "q1", kind: "idle", asked_ms: 600_000, stop_ms: 900_000 } });
  s.meetingRecordingFake.emit({ type: "notice", notice: { id: "n2", kind: "no_system_audio", at_ms: 5000, detail: "no_callbacks" } });
  await until(async () => (await ofNote(s, recording.note_path))?.question?.kind === "idle");
  const shown = await ofNote(s, recording.note_path);
  assert.deepEqual(shown?.notices.map((n) => n.kind), ["mic_switched", "no_system_audio"]);
  await until(() => s.meetingRecordingFake.notices.length === 3);
  assert.match(s.meetingRecordingFake.notices.find((n) => n.body.startsWith("話し声がありません"))!.body, /メニューバーの Kickoff か、録音のノートの上の行で答えられます/);
  // 「続ける」は録音のコマンドへ送り、取り下げたら問いを消す
  assert.equal((await s.api("POST /api/meeting-recording/continue")).status, 204);
  assert.deepEqual(s.meetingRecordingFake.sent.at(-1), { type: "continue" });
  s.meetingRecordingFake.emit({ type: "question_cleared", id: "q1", answer: "continue" });
  await until(async () => (await ofNote(s, recording.note_path))?.question === null);
  // つなぎ直して同じ状態が届いても、出した知らせは出し直さない（出した ID を区切りの置き場に残す）
  const dir = path.join(s.k.paths.dataDir, MEETING_RECORDING_DATA_FOLDER, id);
  await until(() => fs.existsSync(path.join(dir, "notified.json")) && JSON.parse(fs.readFileSync(path.join(dir, "notified.json"), "utf8")).length === 3);
  s.meetingRecordingFake.emit({ type: "state", state: testRecorderState({ id, dir, notices: [early] }) });
  await s.api("GET /api/meeting-recording");
  assert.equal(s.meetingRecordingFake.notices.length, 3);
});

test("Mac の音が届いて録音のコマンドが知らせを取り下げたら、上の行から消す。ほかの知らせは残り、Mac の通知は出し直さない", async () => {
  const s = setup({ features: ["meetingRecording", "settings"] });
  const { recording, id, dir } = await startRecording(s);
  const mic = { id: "n1", kind: "mic_switched", at_ms: 1000, detail: "AirPods" };
  const silent = { id: "n2", kind: "no_system_audio", at_ms: 5000, detail: null };
  for (const notice of [mic, silent]) s.meetingRecordingFake.emit({ type: "notice", notice });
  await until(async () => (await ofNote(s, recording.note_path))?.notices.length === 2);
  await until(() => s.meetingRecordingFake.notices.length === 2);
  s.meetingRecordingFake.emit({ type: "state", state: testRecorderState({ id, dir, notices: [mic] }) });
  await until(async () => (await ofNote(s, recording.note_path))?.notices.length === 1);
  const shown = await ofNote(s, recording.note_path);
  assert.deepEqual([shown?.state, shown?.notices.map((n) => n.kind)], ["recording", ["mic_switched"]]);
  assert.equal(s.meetingRecordingFake.notices.length, 2);
});

test("止まった理由（スリープ・ディスク・Mac の終了など）: 利用者が止めたのでなければ Mac の通知で知らせ、続きを録れることを添える。まとめずに止まった録音はまとめてから置く", async () => {
  const s = setup({ features: ["meetingRecording", "settings"] });
  const { recording, id, dir } = await startRecording(s);
  // まとめの偽物は区切りの置き場の audio.m4a を返す
  fs.writeFileSync(path.join(dir, "audio.m4a"), "m4a");
  s.meetingRecordingFake.emit({ type: "stopped", state: testRecorderState({ id, dir, state: "stopped", stop_reason: "terminated", audio: null, elapsed_ms: 30_000 }) });
  await until(async () => (await getRecording(s, recording.id)).state === "done");
  assert.equal((await getRecording(s, recording.id)).stop_reason, "terminated");
  assert.deepEqual(s.meetingRecordingFake.merged, [dir]);
  assert.match(s.meetingRecordingFake.notices.at(-1)!.body, /^Mac の終了で止まりました。録音のノートの上の行の「続きを録る」/);
});

test("続きを録る: 同じノートに同じ音で録り、音声は「-続き2.m4a」、行の時刻は前の音声の長さを足す。録音中・まとめ終える前・古い録音からは録れない", async () => {
  const s = setup({ features: ["meetingRecording", "settings"] });
  const first = await startRecording(s);
  const params = { recordingId: first.recording.id };
  // 録音中は録れない
  assert.equal((await s.api("POST /api/meeting-recordings/:recordingId/continuation", { params })).status, 409);
  await stopWith(s, { ...first, recordingId: first.recording.id }, "sleep", 45_000);
  const res = await s.api("POST /api/meeting-recordings/:recordingId/continuation", { params });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  const stem = path.posix.basename(first.recording.note_path, ".md");
  assert.equal(res.body.note_path, first.recording.note_path);
  assert.deepEqual(res.body.audio_files, [{ name: `${stem}-続き2.m4a`, duration_ms: null }]);
  assert.deepEqual(s.meetingRecordingFake.spawned.at(-1)!.source, { kind: "all" });
  // 上の行はノートのいちばん新しい録音（続き）を見る。前の録音は earlier に古い順に（話者の名前の欄・続けて再生）
  assert.equal((await ofNote(s, first.recording.note_path))?.id, res.body.id);
  const both = await s.api("GET /api/meeting-recording/of-note", { query: { project_id: s.project.id, area: "notes", path: first.recording.note_path } });
  assert.deepEqual(both.body.earlier.map((r) => r.id), [first.recording.id]);
  const second = { id: s.meetingRecordingFake.spawned.at(-1)!.id, dir: "" };
  second.dir = path.join(s.k.paths.dataDir, MEETING_RECORDING_DATA_FOLDER, second.id);
  fs.mkdirSync(second.dir, { recursive: true });
  s.meetingRecordingFake.emit({ type: "welcome", version: 1, state: testRecorderState(second) });
  emitSegment(s, second, 1);
  await until(async () => (await readNote(s, first.recording.note_path)).includes("続き2.m4a#t="));
  // 1 本目が 45 秒なので、行の先頭の時刻は 0:00:45 から
  assert.match(await readNote(s, first.recording.note_path), /\[0:00:45\]\(.*-続き2\.m4a#t=0\) 時刻付きの文/);
  // 古い録音からは続きを録らない（続きがもうある）
  await stopWith(s, { ...second, recordingId: res.body.id }, "unanswered");
  assert.equal((await s.api("POST /api/meeting-recordings/:recordingId/continuation", { params })).status, 409);
});

test("録音のコマンドが落ちた: Kickoff が動いていれば同じノートの続きに録り直し、録れなかった時間をノートと知らせに出す。すぐ落ちた録音は録り直さない", async () => {
  const s = setup({ features: ["meetingRecording", "settings"] });
  const { recording, id, dir } = await startRecording(s);
  const segment = emitSegment(s, { id, dir }, 1);
  await until(async () => (await readNote(s, recording.note_path)).includes("時刻付きの文"));
  // 落ちた: 状態のファイルは録っている途中のまま
  fs.writeFileSync(path.join(dir, "recorder.json"), JSON.stringify(testRecorderState({ id, dir, segments: [segment], elapsed_ms: 31_000 })));
  fs.writeFileSync(path.join(dir, "audio.m4a"), "m4a");
  s.meetingRecordingFake.end();
  await until(() => s.meetingRecordingFake.spawned.length === 2, 5000);
  await until(async () => (await getRecording(s, recording.id)).state === "done");
  assert.equal((await getRecording(s, recording.id)).stop_reason, "error");
  assert.deepEqual(s.meetingRecordingFake.merged, [dir]);
  await until(async () => (await readNote(s, recording.note_path)).includes("続きを録り直しました"));
  assert.match(await readNote(s, recording.note_path), /時刻付きの文\n（会議の録音のコマンドが止まったので、続きを録り直しました。0:00:30 のあと約 \d+ 秒は録れていません）\n$/);
  assert.ok(s.meetingRecordingFake.notices.some((n) => n.body.startsWith("会議の録音のコマンドが止まったので、続きを録り直しました")));
  const next = await ofNote(s, recording.note_path);
  assert.equal(next?.state, "recording");
  assert.match(next?.audio_files[0].name ?? "", /-続き2\.m4a$/);

  // 録り始めてすぐ落ちた（30 秒より短い）録音は録り直さない（起こすたびに落ちる録音のコマンドを起こし続けないため）
  const s2 = setup({ features: ["meetingRecording", "settings"] });
  const short = await startRecording(s2);
  s2.meetingRecordingFake.end();
  await until(async () => (await getRecording(s2, short.recording.id)).state !== "recording", 5000);
  assert.equal(s2.meetingRecordingFake.spawned.length, 1);
});

test("古い記録: 残した状態を読めなければ区切りをノートの隣の「-区切り」に移して知らせ、話せない古い録音のコマンドは止めて「Kickoff の作り直しで止まりました」にする", async () => {
  const s = setup({ features: ["meetingRecording", "settings"] });
  const { recording, id, dir } = await startRecording(s);
  emitSegment(s, { id, dir }, 1);
  fs.writeFileSync(path.join(dir, "recorder.json"), JSON.stringify({ format: 99, state: "recording" }));
  s.meetingRecordingFake.end();
  await until(async () => (await getRecording(s, recording.id)).state === "failed", 5000);
  assert.equal((await getRecording(s, recording.id)).error, "この録音の続きを扱えませんでした（音声は残しました）");
  const notesDir = (await s.api("GET /api/projects/:projectId/notes", { params: { projectId: s.project.id } })).body.dir;
  assert.ok(fs.existsSync(path.join(notesDir, `${recording.note_path.slice(0, -3)}-区切り`, "seg-0001.caf")));
  assert.equal(fs.existsSync(dir), false);
  assert.equal(s.meetingRecordingFake.notices.at(-1)!.body, "この録音の続きを扱えませんでした（音声は残しました）");
  // 扱えなかった録音は音声を置いていないので、人数を入れて分け直せない（分け直すと「扱えなかった」が消える）
  const again = await s.api("POST /api/meeting-recordings/:recordingId/diarize", { params: { recordingId: String(recording.id) }, body: { counts: { mic: 2, app: null } } });
  assert.equal(again.status, 409);
  assert.equal((await getRecording(s, recording.id)).state, "failed");

  const s2 =setup({ features: ["meetingRecording", "settings"] });
  const old = await startRecording(s2);
  fs.writeFileSync(path.join(old.dir, "audio.m4a"), "m4a");
  fs.writeFileSync(path.join(old.dir, "recorder.json"), JSON.stringify(testRecorderState({ id: old.id, dir: old.dir, state: "stopped", stop_reason: "user", audio: "audio.m4a" })));
  s2.meetingRecordingFake.incompatible = true;
  s2.meetingRecordingFake.running = true;
  s2.meetingRecordingFake.end();
  s2.meetingRecordingFake.running = true;
  await until(async () => (await getRecording(s2, old.recording.id)).state === "done", 5000);
  assert.equal((await getRecording(s2, old.recording.id)).stop_reason, "incompatible");
  assert.equal(s2.meetingRecordingFake.merged.length, 0);
});

test("起こし直す: 起こせなかった区切りの数を返し、まとめた音声からその区切りを書き出して起こし、その行だけを置き換える", async () => {
  const s = setup({ features: ["meetingRecording", "settings"] });
  const at = await startRecording(s);
  emitSegment(s, at, 1, false);
  await until(async () => (await readNote(s, at.recording.note_path)).includes("起こせませんでした"));
  await stopWith(s, { ...at, recordingId: at.recording.id }, "user");
  assert.equal((await getRecording(s, at.recording.id)).untranscribed, 1);
  // 始めの用意（一時フォルダ）で失敗しても、元の状態に戻り、もう一度頼める
  vi.stubEnv("TMPDIR", path.join(at.dir, "ない"));
  assert.equal((await s.api("POST /api/meeting-recordings/:recordingId/retranscribe", { params: { recordingId: at.recording.id } })).status, 202);
  await until(() => s.meetingRecordingFake.busy.at(-1) === false);
  vi.unstubAllEnvs();
  assert.equal((await getRecording(s, at.recording.id)).state, "done");
  assert.equal(s.meetingRecordingFake.extracted.length, 0);
  const res = await s.api("POST /api/meeting-recordings/:recordingId/retranscribe", { params: { recordingId: at.recording.id } });
  assert.equal(res.status, 202);
  await until(async () => (await getRecording(s, at.recording.id)).untranscribed === 0 && (await getRecording(s, at.recording.id)).state === "done");
  const note = await readNote(s, at.recording.note_path);
  assert.ok(!note.includes("起こせませんでした"));
  assert.match(note, /\[0:00:00\]\(.*\.m4a#t=0\) 時刻付きの文\n$/);
  assert.deepEqual(s.meetingRecordingFake.extracted.map(([audio, from, to]) => [path.basename(audio), from, to]), [[at.recording.audio_files[0].name, 0, 30_000]]);
  // 起こし直す所がなければ 409
  assert.equal((await s.api("POST /api/meeting-recordings/:recordingId/retranscribe", { params: { recordingId: at.recording.id } })).status, 409);
});

test("人の移動・ゴミ箱を断る: 録音中は録音のノートと音声とそのフォルダを動かせず、ゴミ箱にも入れられない。済めばできる。許可の設定はメインに開いてもらう", async () => {
  const s = setup({ features: ["meetingRecording", "settings"] });
  const at = await startRecording(s);
  const params = { projectId: s.project.id };
  const move = (from: string, to: string) => s.api("POST /api/projects/:projectId/notes/move", { params, body: { from, to } });
  // 守りはノートを作る前に付く（始めた応答のすぐあとに動かしても断る）
  assert.equal((await move(at.recording.note_path, "ほか.md")).status, 409);
  assert.equal((await move("_recordings", "録音2")).status, 409);
  assert.equal((await s.api("DELETE /api/projects/:projectId/note", { params, query: { path: at.recording.note_path } })).status, 409);
  await stopWith(s, { ...at, recordingId: at.recording.id }, "user");
  // 済んだら動かせる（動かせたら 2 回目は動かさない）
  let moved = false;
  await until(async () => (moved ||= (await move(at.recording.note_path, "ほか.md")).status === 200), 5000);
  assert.equal((await s.api("POST /api/meeting-recording/open-privacy", { body: { pane: "system_audio" } })).status, 204);
  assert.deepEqual(s.meetingRecordingFake.privacy, ["system_audio"]);
});
