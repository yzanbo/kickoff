// API のテスト: 録音のノートを Kickoff の中で動かす・名前を変える・ゴミ箱に入れるとき（組の音声を一緒にし、本文のリンクと表を付け替える）と、
// 録音中のプロジェクトの削除・ノートのフォルダの変更の断り（共通の準備は testing/testServer.ts）
import assert from "node:assert/strict";
import path from "node:path";
import { test } from "vitest";
import { setup, until } from "@/app/core/testing/testServer";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { emitSegment, ofNote, readNote, startRecording, stopWith, type Setup } from "@/features/meetingRecording/testing/recordingSteps";

const filesOf = async (s: Setup) =>
  (await s.api("GET /api/projects/:projectId/notes", { params: { projectId: s.project.id } })).body.entries.filter((e) => !e.dir).map((e) => e.path).sort();

/** 文字起こしの行が 1 つある、済んだ録音（音声はノートの隣） */
async function doneRecording(s: Setup) {
  const at = await startRecording(s);
  emitSegment(s, at, 1);
  await until(async () => (await readNote(s, at.recording.note_path)).includes("時刻付きの文"));
  await stopWith(s, { ...at, recordingId: at.recording.id }, null);
  return at;
}

test("組の音声も一緒に動かす: 名前を変えれば音声の名前と本文のリンクも変え、フォルダへ動かせば音声も付いていく。音声だけの名前の変更もリンクを直す。ゴミ箱には一緒に入れる", async () => {
  const s = setup({ features: ["meetingRecording", "settings"] });
  const at = await doneRecording(s);
  const params = { projectId: s.project.id };
  const move = async (from: string, to: string) => assert.equal((await s.api("POST /api/projects/:projectId/notes/move", { params, body: { from, to } })).status, 200);
  const stem = at.recording.note_path.slice(0, -3);
  assert.deepEqual(await filesOf(s), [`${stem}.m4a`, `${stem}.md`]);
  // 名前を変える: 音声も同じ名前にし、本文の時刻のリンクを付け替え、録音は新しいパスで引ける（済んだ様子が守りに届くまで待つ。動かせたら 2 回目は動かさない）
  let moved = false;
  await until(async () => (moved ||= (await s.api("POST /api/projects/:projectId/notes/move", { params, body: { from: at.recording.note_path, to: "_recordings/定例.md" } })).status === 200));
  assert.deepEqual(await filesOf(s), ["_recordings/定例.m4a", "_recordings/定例.md"]);
  assert.match(await readNote(s, "_recordings/定例.md"), /\[0:00:00\]\(定例\.m4a#t=0\) 時刻付きの文/);
  assert.deepEqual((await ofNote(s, "_recordings/定例.md"))?.audio_files.map((f) => f.name), ["定例.m4a"]);
  assert.equal(await ofNote(s, at.recording.note_path), null);
  // ほかのフォルダへ: 音声も付いていく（同じフォルダからのリンクなので本文はそのまま）。フォルダごと動かしても録音を見失わない
  await move("_recordings/定例.md", "会議/定例.md");
  await move("会議", "会議2");
  assert.deepEqual(await filesOf(s), ["会議2/定例.m4a", "会議2/定例.md"]);
  assert.equal((await ofNote(s, "会議2/定例.md"))?.id, at.recording.id);
  // 音声だけの名前を変える: 本文のリンクと録音の音声の名前を直す
  await move("会議2/定例.m4a", "会議2/定例 音声.m4a");
  assert.match(await readNote(s, "会議2/定例.md"), /\]\(定例%20音声\.m4a#t=0\)/);
  assert.deepEqual((await ofNote(s, "会議2/定例.md"))?.audio_files.map((f) => f.name), ["定例 音声.m4a"]);
  // 組の音声の行き先に同じ名前があれば、ノートも動かさずに 409
  assert.equal((await s.api("POST /api/projects/:projectId/notes", { params, body: { path: "会議2/別 音声.m4a", content: "x" } })).status, 201);
  assert.equal((await s.api("POST /api/projects/:projectId/notes/move", { params, body: { from: "会議2/定例.md", to: "会議2/別.md" } })).status, 409);
  assert.deepEqual(await filesOf(s), ["会議2/別 音声.m4a", "会議2/定例 音声.m4a", "会議2/定例.md"]);
  // 画面が音声だけをゴミ箱に入れる前の確かめ: 組のノートを答える（組でないファイルは null）
  const ofAudio = async (file: string) => (await s.api("GET /api/meeting-recording/of-audio", { query: { project_id: s.project.id, area: "notes", path: file } })).body.note_path;
  assert.equal(await ofAudio("会議2/定例 音声.m4a"), "会議2/定例.md");
  assert.equal(await ofAudio("会議2/別 音声.m4a"), null);
  // ゴミ箱: 組の音声も同じ行に入れ、戻すと一緒に戻る
  const trashed = await s.api("DELETE /api/projects/:projectId/note", { params, query: { path: "会議2/定例.md" } });
  assert.equal(trashed.status, 200);
  assert.deepEqual(await filesOf(s), ["会議2/別 音声.m4a"]);
  assert.equal((await s.api("POST /api/trash/:itemId/restore", { params: { itemId: trashed.body.trash_id }, body: {} })).status, 200);
  assert.deepEqual(await filesOf(s), ["会議2/別 音声.m4a", "会議2/定例 音声.m4a", "会議2/定例.md"]);
});

test("録音ごとのフォルダ: 作ったあとはふつうのフォルダ。ノートの名前を変えると音声だけが付いてきて、フォルダとまとめはそのまま。フォルダの名前を変えても録音を見失わず、同じフォルダに続きを録れる", async () => {
  const s = setup({ features: ["meetingRecording", "settings"] });
  const at = await doneRecording(s);
  const params = { projectId: s.project.id };
  const folder = path.posix.dirname(at.recording.note_path);
  const summary = at.recording.note_path.replace(/\.md$/, "-まとめ.md");
  assert.equal((await s.api("POST /api/projects/:projectId/notes", { params, body: { path: summary, content: "まとめ" } })).status, 201);
  let moved = false;
  await until(async () => (moved ||= (await s.api("POST /api/projects/:projectId/notes/move", { params, body: { from: at.recording.note_path, to: `${folder}/定例.md` } })).status === 200));
  assert.deepEqual(await filesOf(s), [summary, `${folder}/定例.m4a`, `${folder}/定例.md`].sort());
  assert.equal((await s.api("POST /api/projects/:projectId/notes/move", { params, body: { from: folder, to: "_recordings/定例会議" } })).status, 200);
  assert.equal((await ofNote(s, "_recordings/定例会議/定例.md"))?.id, at.recording.id);
  const next = await s.api("POST /api/meeting-recordings/:recordingId/continuation", { params: { recordingId: at.recording.id } });
  assert.equal(next.status, 201, JSON.stringify(next.body));
  assert.equal(next.body.note_path, "_recordings/定例会議/定例.md");
  assert.deepEqual(next.body.audio_files.map((f) => f.name), ["定例-続き2.m4a"]);
});

test("フォルダに分ける前の録音（録音の直下のノートと音声）: 続きを録る・名前を変えるが、同じ場所でそのまま使える", async () => {
  const s = setup({ features: ["meetingRecording", "settings"] });
  const at = await doneRecording(s);
  const params = { projectId: s.project.id };
  const old = `_recordings/${path.posix.basename(at.recording.note_path)}`;
  let moved = false;
  await until(async () => (moved ||= (await s.api("POST /api/projects/:projectId/notes/move", { params, body: { from: at.recording.note_path, to: old } })).status === 200));
  assert.equal((await s.api("POST /api/projects/:projectId/notes/move", { params, body: { from: old, to: "_recordings/定例.md" } })).status, 200);
  assert.deepEqual(await filesOf(s), ["_recordings/定例.m4a", "_recordings/定例.md"]);
  const next = await s.api("POST /api/meeting-recordings/:recordingId/continuation", { params: { recordingId: at.recording.id } });
  assert.equal(next.status, 201, JSON.stringify(next.body));
  assert.equal(next.body.note_path, "_recordings/定例.md");
});

test("録音中・話者を付けている間は、そのプロジェクトの削除・アーカイブ・ノートのフォルダの変更・ノートの親フォルダの設定の変更を断る。済めばできる", async () => {
  const s = setup({ features: ["meetingRecording", "settings"] });
  const at = await startRecording(s);
  const params = { projectId: s.project.id };
  const deleted = await s.api("DELETE /api/projects/:projectId", { params, query: {} });
  assert.equal(deleted.status, 409);
  assert.match(JSON.stringify(deleted.body), /会議の録音中か、話者の分析・文字起こしの途中のノートがあるので、プロジェクトを削除できません/);
  const folder = tempDir();
  assert.equal((await s.api("PATCH /api/projects/:projectId", { params, body: { note_dir: folder } })).status, 409);
  assert.equal((await s.call("PUT", "/api/settings", { notes_dir: folder })).status, 409);
  const archived = await s.api("PATCH /api/projects/:projectId", { params, body: { archived: true } });
  assert.equal(archived.status, 409);
  assert.match(JSON.stringify(archived.body), /途中のノートがあるので、プロジェクトをアーカイブできません。済んでから行ってください/);
  // ほかの項目は変えられる・アーカイブから戻すのは断らない
  assert.equal((await s.api("PATCH /api/projects/:projectId", { params, body: { archived: false } })).status, 200);
  assert.equal((await s.api("PATCH /api/projects/:projectId", { params, body: { pinned: true } })).status, 200);
  await stopWith(s, { ...at, recordingId: at.recording.id }, null);
  assert.equal((await s.api("PATCH /api/projects/:projectId", { params, body: { note_dir: folder } })).status, 200);
  assert.equal((await s.api("PATCH /api/projects/:projectId", { params, body: { archived: true } })).status, 200);
  assert.equal((await s.api("DELETE /api/projects/:projectId", { params, query: {} })).status, 200);
});
