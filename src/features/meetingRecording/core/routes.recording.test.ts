// API のテスト: 会議の録音（録り始める・区切りを文字にしてノートに足す・止めたあとの音声の置き場と話者・名前・保存との重ね方。共通の準備は testing/testServer.ts）
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import type { BusEvent } from "@shared/foundation/contract";
import { applyNoteOps } from "@shared/meetingRecording/noteOps";
import { MEETING_RECORDING_DATA_FOLDER } from "@shared/meetingRecording/types";
import type { TimedSegment } from "@/features/voice/core/index";
import { errorOf, setup, until } from "@/app/core/testing/testServer";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { testCaf, testRecorderState } from "./testing";

type Setup = ReturnType<typeof setup>;

/** マイク・アプリの側で違う文を返す（偽物は 1 回ごとに timedCalls に足してから timed を読む: 奇数回目がマイク） */
function sideTexts(voiceFake: Setup["voiceFake"], mic: TimedSegment[], app: TimedSegment[]) {
  Object.defineProperty(voiceFake, "timed", { get: () => (voiceFake.timedCalls.length % 2 === 1 ? mic : app), configurable: true });
}
const seg = (startMs: number, endMs: number, text: string): TimedSegment => ({ startMs, endMs, text, tokens: [{ startMs, endMs, text }] });

/** 方法を macOS の音声認識にする（偽物は準備ができている。この Mac の Whisper はモデルのファイルが要る） */
const useMacSpeech = (s: Setup) => s.call("PUT", "/api/settings", { meeting_recording_method: "macos" });

/** 録り始めて、録音のコマンドとつながった様子にする */
async function startRecording(s: Setup) {
  await useMacSpeech(s);
  const res = await s.api("POST /api/meeting-recording/start", { body: { place: { kind: "notes", project_id: s.project.id }, source: { kind: "app", bundle_id: "us.zoom.xos", name: "zoom.us" } } });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  const id = s.meetingRecordingFake.spawned.at(-1)!.id;
  const dir = path.join(s.k.paths.dataDir, MEETING_RECORDING_DATA_FOLDER, id);
  fs.mkdirSync(dir, { recursive: true });
  s.meetingRecordingFake.emit({ type: "welcome", version: 1, state: testRecorderState({ id, dir }) });
  return { recording: res.body, id, dir };
}

/** 区切りのファイル（30 秒・左右）を書いて、録音のコマンドの知らせを送る */
function emitSegment(s: Setup, at: { id: string; dir: string }, index: number, speech: { mic: [number, number][]; app: [number, number][] | null }) {
  const file = `seg-${String(index).padStart(4, "0")}.caf`;
  fs.writeFileSync(path.join(at.dir, file), testCaf({ sampleRate: 1000, frames: 30_000, channels: 2, sample: () => 0 }));
  s.meetingRecordingFake.emit({ type: "segment", segment: { index, file, start_ms: (index - 1) * 30_000, end_ms: index * 30_000, speech } });
}

const readNote = async (s: Setup, notePath: string) => (await s.api("GET /api/projects/:projectId/note", { params: { projectId: s.project.id }, query: { path: notePath } })).body;

test("録り始める: 録音のノートを作り、メインに録音のコマンドを起こしてもらい、前回の置き場所と音を覚える。録音は同時に 1 つ", async () => {
  const s = setup({ features: ["meetingRecording", "settings"] });
  const { recording } = await startRecording(s);
  assert.match(recording.note_path, /^_recordings\/(\d{4}-\d{2}-\d{2} \d{2}-\d{2})\/\1\.md$/);
  assert.equal(recording.state, "recording");
  assert.deepEqual(recording.audio_files, [{ name: `${path.posix.basename(recording.note_path, ".md")}.m4a`, duration_ms: null }]);
  const spawned = s.meetingRecordingFake.spawned[0];
  assert.deepEqual(spawned.source, { kind: "app", bundle_id: "us.zoom.xos", name: "zoom.us" });
  assert.equal(spawned.place, "p のノート");
  assert.equal(spawned.watch.length, 1);
  assert.match((await readNote(s, recording.note_path)).content, /^# 会議の録音 .*\n\n## 文字起こし\n\n$/);
  const status = (await s.api("GET /api/meeting-recording")).body;
  assert.equal(status.available, true);
  assert.equal(status.current?.id, recording.id);
  // ノートの上の行は、ノートのパスから録音を引く
  const ofNote = await s.api("GET /api/meeting-recording/of-note", { query: { project_id: s.project.id, area: "notes", path: recording.note_path } });
  assert.equal(ofNote.body.recording?.id, recording.id);
  assert.equal((await s.call("GET", "/api/status")).body.meeting_recording, true);
  const settings = (await s.call("GET", "/api/settings")).body;
  assert.deepEqual(settings.meeting_recording_last_place, { kind: "notes", project_id: s.project.id });
  const second = await s.api("POST /api/meeting-recording/start", { body: { place: { kind: "notes", project_id: s.project.id }, source: { kind: "none" } } });
  assert.equal(second.status, 409);
  // 止める・続けるは録音のコマンドへ送る
  assert.equal((await s.api("POST /api/meeting-recording/continue")).status, 204);
  assert.equal((await s.api("POST /api/meeting-recording/stop")).status, 204);
  assert.deepEqual(s.meetingRecordingFake.sent, [{ type: "continue" }, { type: "stop" }]);
});

test("録り始められないとき: コアだけの起動は 409（ボタンも出さない）、準備が足りなければ理由で 400、起こせなければノートを残さない", async () => {
  const coreOnly = setup({ features: ["meetingRecording", "settings"] });
  coreOnly.meetingRecordingFake.available = false;
  const s1 = setup({ features: ["meetingRecording", "settings"], fakes: coreOnly });
  assert.equal((await s1.api("GET /api/meeting-recording")).body.available, false);
  const place = { kind: "notes" as const, project_id: s1.project.id };
  assert.equal((await s1.api("POST /api/meeting-recording/start", { body: { place, source: { kind: "none" } } })).status, 409);

  const s2 = setup({ features: ["meetingRecording", "settings"] });
  s2.voiceFake.tools = { whisper: null, ffmpeg: "/fake/ffmpeg" };
  const missing = await s2.api("POST /api/meeting-recording/start", { body: { place: { kind: "notes", project_id: s2.project.id }, source: { kind: "none" } } });
  assert.equal(missing.status, 400);
  assert.match(errorOf(missing), /whisper-cli が見つかりません/);
  assert.equal(s2.meetingRecordingFake.spawned.length, 0);

  const s3 = setup({ features: ["meetingRecording", "settings"] });
  await useMacSpeech(s3);
  s3.meetingRecordingFake.spawnResult = { ok: false, error: "マイクの許可がありません" };
  const failed = await s3.api("POST /api/meeting-recording/start", { body: { place: { kind: "notes", project_id: s3.project.id }, source: { kind: "none" } } });
  assert.equal(failed.status, 500);
  assert.match(errorOf(failed), /マイクの許可がありません/);
  assert.equal((await s3.api("GET /api/projects/:projectId/notes", { params: { projectId: s3.project.id } })).body.entries.length, 0);
  assert.equal((await s3.api("GET /api/meeting-recording")).body.current, null);
});

test("区切りを文字にする: 側ごとに起こして時刻の順に足し、スピーカーの声の写り（二重）はマイクの側から落とす。起こせなかった区切りは行を残す", async () => {
  const s = setup({ features: ["meetingRecording", "settings"] });
  const events: BusEvent[] = [];
  s.bus.subscribe((e) => void events.push(e));
  const { recording, id, dir } = await startRecording(s);
  sideTexts(s.voiceFake, [seg(0, 1500, "はい、お願いします"), seg(3000, 5000, "それでは次の議題に移りたいと思います")], [seg(2500, 5200, "それでは次の議題に移りたいと思います")]);
  emitSegment(s, { id, dir }, 1, { mic: [[1000, 7000]], app: [[3000, 8000]] });
  await until(async () => (await readNote(s, recording.note_path)).content.includes("議題"));
  const content: string = (await readNote(s, recording.note_path)).content;
  // リンクの空白は %20。マイクの側の 2 つ目（アプリの側と同じ文）は落とし、アプリの側の文が残る
  const audio = recording.audio_files[0].name.replace(/ /g, "%20");
  assert.equal(content.split("## 文字起こし\n\n")[1], `[0:00:00](${audio}#t=0.7) はい、お願いします\n[0:00:05](${audio}#t=5.2) それでは次の議題に移りたいと思います\n`);
  // 側ごとに、話し声の範囲（前後 0.3 秒）だけを 1 チャンネルの WAV にして渡した
  assert.equal(s.voiceFake.timedCalls.length, 2);
  // 開いている編集へは、当てた操作と当てたあとの指紋を知らせる（録り始めたことも知らせる）
  const op = events.find((e) => e.type === "meeting_recording_note_op" && e.op.kind === "append");
  assert.equal(op?.type === "meeting_recording_note_op" && op.fingerprint, (await readNote(s, recording.note_path)).hash);
  assert.ok(events.some((e) => e.type === "meeting_recording" && e.recording.id === recording.id));
  // 起こせなかった区切り（ファイルが読めない）は、起こせなかった行を置く
  s.meetingRecordingFake.emit({ type: "segment", segment: { index: 2, file: "seg-0002.caf", start_ms: 30_000, end_ms: 60_000, speech: { mic: [[0, 1000]], app: [] } } });
  await until(async () => (await readNote(s, recording.note_path)).content.includes("起こせませんでした"));
  assert.match((await readNote(s, recording.note_path)).content, /（ここは起こせませんでした 0:00:30〜0:01:00）\n$/);
});

test("止めたあと: 音声をノートの隣に置き、側ごとに話者を分けて差し込み、名前を付けられる。分けている間は更新を待たせる", async () => {
  const s = setup({ features: ["meetingRecording", "settings"] });
  const { recording, id, dir } = await startRecording(s);
  sideTexts(s.voiceFake, [seg(0, 2000, "おはようございます")], [seg(1000, 3000, "よろしくお願いします")]);
  emitSegment(s, { id, dir }, 1, { mic: [[500, 2500]], app: [[1500, 4000]] });
  fs.writeFileSync(path.join(dir, "audio.m4a"), "m4a");
  s.meetingRecordingFake.turns = { 0: [{ startMs: 0, endMs: 3000, speaker: 0 }], 1: [{ startMs: 2000, endMs: 5000, speaker: 0 }] };
  s.meetingRecordingFake.emit({ type: "stopped", state: testRecorderState({ id, dir, state: "stopped", stop_reason: "user", audio: "audio.m4a", elapsed_ms: 30_000 }) });
  await until(async () => (await s.api("GET /api/meeting-recordings/:recordingId", { params: { recordingId: recording.id } })).body.state === "done");
  const done = (await s.api("GET /api/meeting-recordings/:recordingId", { params: { recordingId: recording.id } })).body;
  assert.deepEqual(done.audio_files, [{ name: recording.audio_files[0].name, duration_ms: 30_000 }]);
  assert.equal(done.stop_reason, null);
  assert.deepEqual(done.speakers?.labels, ["話者 1", "話者 2"]);
  // 音声はノートの隣へ動かし、区切りの置き場は消した
  const notes = (await s.api("GET /api/projects/:projectId/notes", { params: { projectId: s.project.id } })).body;
  assert.ok(fs.existsSync(path.join(notes.dir, path.dirname(recording.note_path), recording.audio_files[0].name)));
  assert.equal(fs.existsSync(dir), false);
  assert.deepEqual(s.meetingRecordingFake.diarized.map((r) => [r.channel, r.speakers]), [[0, null], [1, null]]);
  assert.deepEqual(s.meetingRecordingFake.busy, [true, false]);
  let content: string = (await readNote(s, recording.note_path)).content;
  assert.match(content, /\) 話者 1: おはようございます\n.*\) 話者 2: よろしくお願いします\n$/);

  const named = await s.api("PUT /api/meeting-recordings/:recordingId/speakers", { params: { recordingId: recording.id }, body: { names: { "話者 1": "田中", "話者 2": " " } } });
  assert.deepEqual(named.body.names, { "話者 1": "田中" });
  content = (await readNote(s, recording.note_path)).content;
  assert.match(content, /\) 田中: おはようございます\n.*\) 話者 2: よろしくお願いします/);

  // 人数を入れて分け直す（付けた名前の対応は残す）
  const redo = await s.api("POST /api/meeting-recordings/:recordingId/diarize", { params: { recordingId: recording.id }, body: { counts: { mic: 2, app: null } } });
  assert.equal(redo.status, 202);
  await until(async () => (await s.api("GET /api/meeting-recordings/:recordingId", { params: { recordingId: recording.id } })).body.state === "done");
  assert.deepEqual(s.meetingRecordingFake.diarized.slice(2).map((r) => [r.channel, r.speakers]), [[0, 2], [1, null]]);
  assert.match((await readNote(s, recording.note_path)).content, /\) 田中: おはようございます/);
});

test("話者を付けられなかったら: 文は残し、話者なしの様子と理由を返す（分け直せる）", async () => {
  const s = setup({ features: ["meetingRecording", "settings"] });
  const { recording, id, dir } = await startRecording(s);
  fs.writeFileSync(path.join(dir, "audio.m4a"), "m4a");
  s.meetingRecordingFake.diarizeError = "モデルを落とせません";
  s.meetingRecordingFake.emit({ type: "stopped", state: testRecorderState({ id, dir, state: "stopped", stop_reason: "disk", audio: "audio.m4a" }) });
  await until(async () => (await s.api("GET /api/meeting-recordings/:recordingId", { params: { recordingId: recording.id } })).body.state === "no_speakers");
  const row = (await s.api("GET /api/meeting-recordings/:recordingId", { params: { recordingId: recording.id } })).body;
  assert.equal(row.stop_reason, "disk");
  assert.match(row.error ?? "", /モデルを落とせません/);
});

test("保存との重ね方: 開いたあとにコアが書き足していても、⌘S は 409 にせず、まだ見ていない書き足しを利用者の文に当て直して保存する", async () => {
  const s = setup({ features: ["meetingRecording", "settings"] });
  const { recording, id, dir } = await startRecording(s);
  const opened = await readNote(s, recording.note_path);
  sideTexts(s.voiceFake, [seg(0, 1000, "遅れて届いた文")], []);
  emitSegment(s, { id, dir }, 1, { mic: [[0, 1000]], app: null });
  await until(async () => (await readNote(s, recording.note_path)).content.includes("遅れて届いた文"));
  const draft = opened.content.replace("## 文字起こし\n", "- 利用者のメモ\n\n## 文字起こし\n");
  const saved = await s.api("PUT /api/projects/:projectId/note", { params: { projectId: s.project.id }, body: { path: recording.note_path, content: draft, base_hash: opened.hash } });
  assert.equal(saved.status, 200);
  const after: string = (await readNote(s, recording.note_path)).content;
  assert.ok(after.includes("- 利用者のメモ"));
  assert.ok(after.includes("遅れて届いた文"));
  // 録音のノートでない・元の指紋が分からないものは今までどおり 409
  const stale = await s.api("PUT /api/projects/:projectId/note", { params: { projectId: s.project.id }, body: { path: recording.note_path, content: "上書き", base_hash: "0000" } });
  assert.equal(stale.status, 409);
  // 書きかけを片付けたら、古い操作は消してよい
  assert.equal((await s.api("POST /api/meeting-recording/note-settled", { body: { project_id: s.project.id, area: "notes", path: recording.note_path, fingerprint: null } })).status, 204);
});

test("ほかのアプリの上でも効くキー: 前回の置き場所と音ですぐ録り始め、前回がない・使えなければ録らずに知らせてメニューバーのメニューを開く", async () => {
  const s = setup({ features: ["meetingRecording", "settings"] });
  await useMacSpeech(s);
  s.meetingRecordingFake.pressKey();
  await until(() => s.meetingRecordingFake.notices.length === 1);
  assert.equal(s.meetingRecordingFake.notices[0].title, "会議の録音を始められませんでした");
  assert.equal(s.meetingRecordingFake.notices[0].openMenu, true);
  for (const place of [{ kind: "notes", project_id: 999 }, { kind: "hidden", project_id: s.project.id }]) {
    await s.call("PUT", "/api/settings", { meeting_recording_last_place: place });
    const before = s.meetingRecordingFake.notices.length;
    s.meetingRecordingFake.pressKey();
    await until(() => s.meetingRecordingFake.notices.length === before + 1);
    assert.equal(s.meetingRecordingFake.notices.at(-1)!.openMenu, true);
  }
  assert.equal(s.meetingRecordingFake.spawned.length, 0);
  await s.call("PUT", "/api/settings", { meeting_recording_last_place: { kind: "notes", project_id: s.project.id }, meeting_recording_last_source: { kind: "all" } });
  s.meetingRecordingFake.pressKey();
  await until(() => s.meetingRecordingFake.spawned.length === 1);
  assert.deepEqual(s.meetingRecordingFake.spawned[0].source, { kind: "all" });
});

test("メニューバーの置き場所: プロジェクトの名前を付けて並べて送り、選んだ置き場所と前回の音で録り始め、そこを先頭に送り直す", async () => {
  const s = setup({ features: ["meetingRecording", "settings"] });
  await useMacSpeech(s);
  await until(() => s.meetingRecordingFake.places.length > 0);
  const key = `notes:${s.project.id}`;
  assert.ok(s.meetingRecordingFake.places.at(-1)!.some((p) => p.key === key && p.label === `${s.project.name} のノート`));
  await s.call("PUT", "/api/settings", { meeting_recording_last_source: { kind: "all" } });
  s.meetingRecordingFake.startAt({ kind: "notes", project_id: s.project.id });
  await until(() => s.meetingRecordingFake.spawned.length === 1);
  assert.deepEqual(s.meetingRecordingFake.spawned[0].source, { kind: "all" });
  await until(() => s.meetingRecordingFake.places.at(-1)![0]?.key === key);
});

test("メニューバーの置き場所: プロジェクトのグループを並べ替えたら、サイドバーと同じ順で送り直す", async () => {
  const s = setup({ features: ["meetingRecording", "settings"] });
  await useMacSpeech(s);
  await until(() => s.meetingRecordingFake.places.length > 0);
  const other = s.store.projects.create({ name: "B", repo_path: tempDir(), provider: "claude" });
  const group = async (name: string, projectId: number) => (await s.api("POST /api/project-groups", { body: { name, project_id: projectId } })).body.id;
  const ids = [await group("仕事", s.project.id), await group("個人", other.id)];
  const sent = () => s.meetingRecordingFake.places.at(-1)!.flatMap((p) => (p.key.startsWith("notes:") ? [p.key] : []));
  assert.deepEqual(sent(), [`notes:${s.project.id}`, `notes:${other.id}`]);
  await s.api("PUT /api/project-groups/order", { body: { order: [ids[1], ids[0], null] } });
  assert.deepEqual(sent(), [`notes:${other.id}`, `notes:${s.project.id}`]);
});

test("閉じている間の書きかけ: 書きかけの元の指紋より後の操作と、当てたあとの指紋を返す（録音のノートでなければ null）", async () => {
  const s = setup({ features: ["meetingRecording", "settings"] });
  const { recording, id, dir } = await startRecording(s);
  const opened = await readNote(s, recording.note_path);
  sideTexts(s.voiceFake, [seg(0, 1000, "閉じている間の文")], []);
  emitSegment(s, { id, dir }, 1, { mic: [[0, 1000]], app: null });
  await until(async () => (await readNote(s, recording.note_path)).content.includes("閉じている間の文"));
  const query = { project_id: s.project.id, area: "notes" as const, path: recording.note_path, fingerprint: opened.hash };
  const after = (await s.api("GET /api/meeting-recording/ops-after", { query })).body;
  assert.equal(after.to, (await readNote(s, recording.note_path)).hash);
  const draft = opened.content.replace("## 文字起こし\n", "- 利用者のメモ\n\n## 文字起こし\n");
  const rebased = applyNoteOps(draft, after.ops ?? []);
  assert.ok(rebased.includes("- 利用者のメモ") && rebased.includes("閉じている間の文"));
  assert.deepEqual((await s.api("GET /api/meeting-recording/ops-after", { query: { ...query, path: "ほか.md" } })).body, { ops: null, to: null });
});
