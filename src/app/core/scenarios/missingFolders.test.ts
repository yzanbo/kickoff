// API のテスト: 守るフォルダが Kickoff の外（Finder）で消えたら知らせ、元のフォルダが戻る前に聞かずに作り直さない（タスクの置き場と、会議の録音のフォルダ）
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import { RECORDING_NOTE_FOLDER } from "@shared/meetingRecording/transcript";
import { FOLDER_MISSING } from "@shared/notes/api";
import { TASK_ROOT } from "@shared/tasks/names";
import { setup, until } from "@/app/core/testing/testServer";
import { emitSegment, readNote, startRecording, stopWith, type Setup } from "@/features/meetingRecording/testing/recordingSteps";

const codeOf = (res: { body: unknown }) => (res.body as { code?: string }).code;

/** ノートのフォルダと、知らせている消えたフォルダを読む */
async function notesOf(s: Setup) {
  const list = (await s.api("GET /api/projects/:projectId/notes", { params: { projectId: s.project.id } })).body;
  return { dir: list.dir, missing: list.missing.map(({ path: folder, recreated }) => ({ folder, recreated })) };
}

const dismiss = (s: Setup, folder: string) => s.api("POST /api/projects/:projectId/notes/missing-folder/dismiss", { params: { projectId: s.project.id }, body: { path: folder } });

/** タスクを 1 件作り、タスクの置き場を Finder で別の場所へ動かしたところ */
async function lostTasks() {
  const s = setup({ features: ["notes", "settings", "trash", "tasks", "meetingRecording"] });
  const params = { projectId: s.project.id };
  const create = (name: string, create_folder?: boolean) => s.api("POST /api/projects/:projectId/tasks", { params, body: { name, create_folder } });
  // 新しいプロジェクトでは、フォルダがなくても知らせず、聞かずに作る
  assert.deepEqual((await notesOf(s)).missing, []);
  assert.equal((await create("設計")).status, 201);
  const { dir, missing } = await notesOf(s);
  assert.deepEqual(missing, []);
  const root = path.join(dir, TASK_ROOT);
  const away = path.join(dir, "よけた");
  fs.renameSync(root, away);
  return { s, params, create, root, away };
}

test("タスクの置き場が消えたら知らせ、作ろうとすると 409 の印を付けて断る。元に戻れば知らせを消し、また作れる", async () => {
  const { s, params, create, root, away } = await lostTasks();
  assert.deepEqual((await notesOf(s)).missing, [{ folder: TASK_ROOT, recreated: false }]);
  const refused = [
    await create("別"),
    await s.api("POST /api/projects/:projectId/candidates", { params, body: { title: "案" } }),
    await s.api("POST /api/projects/:projectId/candidate-folders", { params, body: { heading: "見出し" } }),
  ];
  assert.deepEqual(refused.map((r) => [r.status, codeOf(r)]), refused.map(() => [409, FOLDER_MISSING]));
  assert.equal(fs.existsSync(root), false);
  fs.renameSync(away, root);
  assert.deepEqual((await notesOf(s)).missing, []);
  assert.equal((await create("別")).status, 201);
});

test("新しく作ると答えたら、作って知らせを消す。ノートの操作で新しいフォルダができただけなら知らせは残し、元のタスクが 1 つ戻れば消す", async () => {
  const { s, params, create, root, away } = await lostTasks();
  assert.deepEqual((await notesOf(s)).missing, [{ folder: TASK_ROOT, recreated: false }]);
  assert.equal((await s.api("POST /api/projects/:projectId/notes", { params, body: { path: `${TASK_ROOT}/メモ.md` } })).status, 201);
  assert.deepEqual((await notesOf(s)).missing, [{ folder: TASK_ROOT, recreated: true }]);
  assert.equal((await create("別")).status, 409);
  fs.renameSync(path.join(away, "0001_設計"), path.join(root, "0001_設計"));
  assert.deepEqual((await notesOf(s)).missing, []);

  fs.renameSync(root, path.join(away, "もう一度"));
  assert.deepEqual((await notesOf(s)).missing, [{ folder: TASK_ROOT, recreated: false }]);
  assert.equal((await create("別", true)).status, 201);
  assert.deepEqual((await notesOf(s)).missing, []);
});

test("× で閉じたら、次に消えるまで出さない。閉じたあとも、作るときは聞く", async () => {
  const { s, create, root, away } = await lostTasks();
  assert.deepEqual((await dismiss(s, TASK_ROOT)).body, { missing: [] });
  assert.deepEqual((await notesOf(s)).missing, []);
  assert.equal(codeOf(await create("別")), FOLDER_MISSING);
  fs.renameSync(away, root);
  assert.deepEqual((await notesOf(s)).missing, []);
  fs.renameSync(root, away);
  assert.deepEqual((await notesOf(s)).missing, [{ folder: TASK_ROOT, recreated: false }]);
});

/** 済んだ録音を 1 つ作る */
async function recorded(s: Setup) {
  const at = await startRecording(s);
  emitSegment(s, at, 1);
  await until(async () => (await readNote(s, at.recording.note_path)).includes("時刻付きの文"));
  await stopWith(s, { ...at, recordingId: at.recording.id }, null);
  return at.recording.note_path;
}

test("録音のフォルダ: 消えたら知らせる。Kickoff でゴミ箱に入れた録音だけなら知らせず、ゴミ箱から戻したあとに消えればまた知らせる", async () => {
  const s = setup({ features: ["notes", "settings", "trash", "tasks", "meetingRecording"] });
  const note = await recorded(s);
  const { dir, missing } = await notesOf(s);
  assert.deepEqual(missing, []);
  const root = path.join(dir, RECORDING_NOTE_FOLDER);
  fs.renameSync(root, path.join(dir, "よけた"));
  assert.deepEqual((await notesOf(s)).missing, [{ folder: RECORDING_NOTE_FOLDER, recreated: false }]);
  fs.renameSync(path.join(dir, "よけた"), root);

  let trashId = "";
  await until(async () => {
    if (trashId) return true;
    const res = await s.api("DELETE /api/projects/:projectId/note", { params: { projectId: s.project.id }, query: { path: path.posix.dirname(note) } });
    if (res.status === 200) trashId = res.body.trash_id;
    return trashId !== "";
  });
  fs.rmdirSync(root);
  assert.deepEqual((await notesOf(s)).missing, []);
  assert.equal((await s.api("POST /api/trash/:itemId/restore", { params: { itemId: trashId }, body: {} })).status, 200);
  assert.deepEqual((await notesOf(s)).missing, []);
  fs.renameSync(root, path.join(dir, "よけた"));
  assert.deepEqual((await notesOf(s)).missing, [{ folder: RECORDING_NOTE_FOLDER, recreated: false }]);
});

test("会議の録音は、フォルダが消えていても聞かずに始め、新しく作ったことを Mac の通知で知らせる（元のフォルダの知らせは残る）", async () => {
  const s = setup({ features: ["notes", "settings", "trash", "tasks", "meetingRecording"] });
  // 同じ分に始めた録音は同じ名前になるので、前の録音の名前を変えておく
  const from = await recorded(s);
  let moved = false;
  await until(async () => (moved ||= (await s.api("POST /api/projects/:projectId/notes/move", { params: { projectId: s.project.id }, body: { from, to: `${RECORDING_NOTE_FOLDER}/前の録音.md` } })).status === 200));
  const { dir } = await notesOf(s);
  fs.renameSync(path.join(dir, RECORDING_NOTE_FOLDER), path.join(dir, "よけた"));
  await startRecording(s);
  assert.deepEqual((await notesOf(s)).missing, [{ folder: RECORDING_NOTE_FOLDER, recreated: true }]);
  assert.ok(s.meetingRecordingFake.notices.some((n) => n.title.includes("_録音")));
});
