// API のテスト: 引っ越しが済んでいないプロジェクトで止めるもの・止めないものと、画面の知らせ
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import type { FolderMoveUnit } from "@shared/folderMove/types";
import { OLD_TASK_ROOT } from "@shared/tasks/oldNames";
import { TASK_ROOT } from "@shared/tasks/names";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { sendAndWait, untilIdle } from "@/features/chat/core/testing";
import { errorOf, setup, until, watchTools } from "@/app/core/testing/testServer";
import { addFinished, isAbsent, readMark } from "./marks";
import type { FolderMoveRun } from "./run";

const FEATURES = ["folderMove", "queue", "trash"] as const;

const unitOf = (projectId: number, over: Partial<FolderMoveUnit> = {}): FolderMoveUnit => ({ project_ids: [projectId], name: "p", state: "pending", reason: "開けません", missing: [], conflicts: [], moved: false, ...over });

/** 起動のときの引っ越しの結果を、プロジェクトの ID から作って組み立てる */
function start(units: (projectId: number) => FolderMoveUnit[] = () => [], failed: string | null = null) {
  /** 単位の鍵（ノートのフォルダ）は、まだ済んでいないプロジェクトでは見ない */
  const keyed = (unit: FolderMoveUnit) => ({ ...unit, key: "" });
  const run: FolderMoveRun = { units: [], record: null, failed };
  const t = setup({ features: FEATURES, folderMove: run, beforeStart: (_store, project) => void run.units.push(...units(project.id).map(keyed)) });
  const project = { projectId: t.project.id };
  const params = { ...project, number: 1 };
  /** 済んでいたプロジェクトを、済んでいないことにする（起動し直したのと同じ） */
  const holdNow = () => {
    t.k.db.prepare("DELETE FROM meta WHERE key LIKE 'folder_move:%'").run();
    run.units.push(keyed(unitOf(t.project.id)));
  };
  const status = async () => (await t.api("GET /api/folder-move")).body;
  const createTask = (name: string) => t.api("POST /api/projects/:projectId/tasks", { params: project, body: { name } });
  return { ...t, run, project_: project, params, holdNow, status, createTask };
}

test("済んでいないプロジェクトでは、タスクの置き場に触る操作と、新しい録音を 409 で断る。DB だけを変える操作は断らない", async () => {
  const t = start();
  const { api, project_, params } = t;
  assert.equal((await t.createTask("a")).status, 201);
  await t.call("PUT", "/api/settings", { meeting_recording_method: "macos" });
  t.holdNow();
  const refused = [
    await t.createTask("b"),
    await api("PATCH /api/projects/:projectId/tasks/:number", { params, body: { name: "c" } }),
    await api("DELETE /api/projects/:projectId/tasks/:number", { params }),
    await api("POST /api/projects/:projectId/tasks/:number/new-chat", { params, body: { text: "仕様を見て", kind: "spec_review" } }),
    await api("POST /api/projects/:projectId/candidates", { params: project_, body: { title: "案" } }),
    await api("POST /api/projects/:projectId/candidate-folders", { params: project_, body: { heading: "見出し" } }),
    await api("POST /api/meeting-recording/start", { body: { place: { kind: "notes", project_id: t.project.id }, source: { kind: "all" } } }),
  ];
  assert.deepEqual(refused.map((r) => r.status), refused.map(() => 409));
  for (const r of refused) assert.match(errorOf(r), /フォルダの引っ越しが済んでいないので、いまは使えません（開けません）/);
  assert.equal((await api("POST /api/projects/:projectId/tasks/:number/steps", { params, body: { text: "作る" } })).status, 201);
  assert.equal((await api("PATCH /api/projects/:projectId/tasks/:number", { params, body: { state: "impl_waiting", via: "menu" } })).status, 200);
});

test("古い名前のフォルダは動かせず、読み書きはできる。ほかのノートはいつもどおり動かせ、消えたフォルダとも知らせない", async () => {
  const t = start();
  const { api, project_: params } = t;
  assert.equal((await t.createTask("a")).status, 201);
  const { dir } = (await api("GET /api/projects/:projectId/notes", { params })).body;
  fs.renameSync(path.join(dir, TASK_ROOT), path.join(dir, OLD_TASK_ROOT));
  t.holdNow();
  const inside = `${OLD_TASK_ROOT}/メモ.md`;
  assert.equal((await api("POST /api/projects/:projectId/notes", { params, body: { path: inside } })).status, 201);
  for (const from of [OLD_TASK_ROOT, inside]) {
    assert.equal((await api("POST /api/projects/:projectId/notes/move", { params, body: { from, to: "別.md" } })).status, 409);
    assert.equal((await api("DELETE /api/projects/:projectId/note", { params, query: { path: from } })).status, 409);
  }
  assert.equal((await api("POST /api/projects/:projectId/notes", { params, body: { path: "外.md" } })).status, 201);
  assert.equal((await api("POST /api/projects/:projectId/notes/move", { params, body: { from: "外.md", to: "外 2.md" } })).status, 200);
  assert.deepEqual((await api("GET /api/projects/:projectId/notes", { params })).body.missing, []);
});

test("送信待ちのタスクの依頼は、消さずに先頭へ戻して送信待ちを止め、わけをチャットに残す", async () => {
  const t = start();
  const { api, params, provider, runner } = t;
  assert.equal((await t.createTask("a")).status, 201);
  assert.equal((await api("POST /api/projects/:projectId/tasks/:number/steps", { params, body: { text: "作る" } })).status, 201);
  for (const [state, via] of [["impl_waiting", "menu"], ["implementing", "start"]] as const) assert.equal((await api("PATCH /api/projects/:projectId/tasks/:number", { params, body: { state, via } })).status, 200);
  const chat = t.store.chats.create({ project_id: t.project.id, provider: "claude", title: "実装", status: "completed" });
  const release = provider.hold();
  assert.equal((await api("POST /api/chats/:chatId/messages", { params: { chatId: chat.id }, body: { text: "先" } })).status, 200);
  await until(() => provider.prompts.length === 1);
  assert.equal((await api("POST /api/projects/:projectId/tasks/:number/start-chat", { params, body: { chat_id: chat.id, text: "続けて", kind: "continue" } })).body.result, "queued");
  t.holdNow();
  release();
  const notices = () => t.store.events.list(chat.id).flatMap((e) => (e.type === "notice" ? [(e.data as { message: string }).message] : []));
  await until(() => notices().some((n) => /引っ越しが済んでいない/.test(n)));
  await untilIdle(t, chat.id);
  assert.notEqual((await runner.queueState(chat.id)).paused, null);
  assert.deepEqual((await runner.queueState(chat.id)).messages.map((m) => m.text), ["続けて"]);
});

test("AI の書き込みは、DB だけを変えるものも断る。読むのは断らない", async () => {
  const t = start();
  assert.equal((await t.createTask("a")).status, 201);
  t.holdNow();
  const tools = watchTools(t, t.mcpTools);
  await sendAndWait(t, { projectId: t.project.id, text: "x" });
  await assert.rejects(tools.call("edit_task", { kind: "add_step", number: 1, text: "作る" }), /引っ越しが済んでいない/);
  await assert.rejects(tools.call("propose_task", { name: "b" }), /引っ越しが済んでいない/);
  await tools.call("read_task", { number: 1 });
});

test("起動のあとに作ったプロジェクトは、動かすものがなければ済んだことにする。古いフォルダがあれば止める", async () => {
  const t = start();
  assert.equal(readMark(t.k.db, t.project.id), null);
  assert.equal((await t.createTask("a")).status, 201);
  assert.notEqual(readMark(t.k.db, t.project.id), null);
  // 印が付く前に、前の Kickoff のノートのフォルダを選んだとき
  const { dir } = (await t.api("GET /api/projects/:projectId/notes", { params: t.project_ })).body;
  fs.mkdirSync(path.join(dir, OLD_TASK_ROOT));
  t.k.db.prepare("DELETE FROM meta WHERE key LIKE 'folder_move:%'").run();
  assert.match(errorOf(await t.createTask("b")), /前の名前のフォルダ「タスク」があります/);
  // ノートのフォルダをまだ決めていなくても、これから決まる場所を見る
  t.k.db.prepare("UPDATE projects SET note_dir = NULL, note_folder = NULL WHERE id = ?").run(t.project.id);
  assert.match(errorOf(await t.createTask("b")), /前の名前のフォルダ「タスク」があります/);
});

test("済んだあとでノートのフォルダを変えたら、前の名前のフォルダがあるときだけ止める", async () => {
  const t = start();
  assert.equal((await t.createTask("a")).status, 201);
  const [plain, old] = [tempDir({ real: true }), tempDir({ real: true })];
  fs.mkdirSync(path.join(old, OLD_TASK_ROOT));
  const change = (dir: string) => t.k.db.prepare("UPDATE projects SET note_dir = ? WHERE id = ?").run(dir, t.project.id);
  change(old);
  assert.match(errorOf(await t.createTask("b")), /前の名前のフォルダ「タスク」があります/);
  change(plain);
  // 引っ越しでは止めない（タスクの置き場がないことは、作り直すかを聞く）
  assert.equal((await t.api("POST /api/projects/:projectId/candidates", { params: t.project_, body: { title: "c", create_folder: true } })).status, 201);
  assert.equal(readMark(t.k.db, t.project.id)?.dirs.includes(plain), true);
});

test("ノートのフォルダがまだないだけなら止めず、済んだことにもしない。記録があるのに見つからなければ止める", async () => {
  const t = start();
  const clear = () => t.k.db.prepare("DELETE FROM meta WHERE key LIKE 'folder_move:%'").run();
  const { dir } = (await t.api("GET /api/projects/:projectId/notes", { params: t.project_ })).body;
  fs.rmSync(dir, { recursive: true, force: true });
  clear();
  assert.equal((await t.createTask("a")).status, 201);
  // 次に見たときは、ノートのフォルダがある
  assert.equal((await t.createTask("b")).status, 201);
  assert.notEqual(readMark(t.k.db, t.project.id), null);
  clear();
  fs.renameSync(dir, `${dir} の写し`);
  assert.match(errorOf(await t.createTask("c")), /ノートのフォルダが見つかりません/);
  assert.equal(readMark(t.k.db, t.project.id), null);
});

test("済んでいない間は、新しい名前のフォルダの中へ、作る・動かす・外から入れるのを断る（書き方を変えても）", async () => {
  const t = start();
  const { api, project_: params } = t;
  assert.equal((await api("POST /api/projects/:projectId/notes", { params, body: { path: "外.md" } })).status, 201);
  const outside = path.join(tempDir(), "x.md");
  fs.writeFileSync(outside, "x");
  t.holdNow();
  for (const to of [`${TASK_ROOT}/x.md`, "_Tasks/x.md", "_recordings/x.md"]) {
    assert.equal((await api("POST /api/projects/:projectId/notes", { params, body: { path: to } })).status, 409, to);
    assert.equal((await api("POST /api/projects/:projectId/notes/move", { params, body: { from: "外.md", to } })).status, 409, to);
  }
  const imported = await api("POST /api/projects/:projectId/notes/import", { params, body: { sources: [outside], dir: TASK_ROOT, copy: false } });
  assert.deepEqual([imported.body.imported, imported.body.failed.length, fs.existsSync(outside)], [[], 1, true]);
  assert.deepEqual((await api("GET /api/projects/:projectId/notes", { params })).body.entries.map((e) => e.path), ["外.md"]);
});

test("開発版なので動かさないときは、起動し直すように言わない", async () => {
  const t = start((id) => [unitOf(id, { state: "outside", reason: "開発版です" })]);
  assert.match(errorOf(await t.createTask("a")), /いまは使えません（開発版です）$/);
});

test("引っ越しを始められなかったら、印のないプロジェクトを全部止める", async () => {
  const t = start(undefined, "記録を読めません");
  assert.match(errorOf(await t.createTask("a")), /記録を読めません/);
  assert.equal((await t.status()).failed, "記録を読めません");
});

test("知らせ: 済んだことは閉じるまで残り、済んでいないことは閉じたら次の起動まで出さない", async () => {
  const t = start((id) => [unitOf(id, { name: "q" })]);
  addFinished(t.k.db, "p", ["設計.md"]);
  const before = await t.status();
  assert.deepEqual([before.finished, before.waiting.map((u) => u.name)], [{ names: ["p"], conflicts: ["設計.md"] }, ["q"]]);
  const seen: string[] = [];
  t.bus.subscribe((e) => void seen.push(e.type));
  assert.equal((await t.api("POST /api/folder-move/dismiss")).status, 204);
  assert.deepEqual(await t.status(), { finished: null, waiting: [], failed: null });
  assert.ok(seen.includes("folder_move"));
});

test("ないまま済ませる: 見つからないフォルダのある単位の、全部のプロジェクトに決めた印を付ける。なければ 409", async () => {
  const t = start((id) => [unitOf(id, { project_ids: [id, 99], missing: [OLD_TASK_ROOT] })]);
  assert.equal((await t.api("POST /api/folder-move/absent", { body: { project_id: 98 } })).status, 409);
  assert.equal((await t.api("POST /api/folder-move/absent", { body: { project_id: t.project.id } })).status, 204);
  assert.deepEqual([t.project.id, 99].map((id) => isAbsent(t.k.db, id)), [true, true]);
});
