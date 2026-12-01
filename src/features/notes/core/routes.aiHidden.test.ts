// API のテスト: AI に見せないノート（置き場 area = ai_hidden。親フォルダの下の _ai-hidden/<ノートのフォルダ名>・共通は _ai-hidden/_common・
// AI に渡す場所と重なれば使えない・一覧・読む・書く・作る・名前の変更・フォルダ・見張り・検索・ノートのチャットは作れない）
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { EventEmitter } from "node:events";
import { test, vi } from "vitest";
import type { BusEvent } from "@shared/foundation/contract";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { setup } from "@/app/core/testing/testServer";
import { until } from "@/app/core/testing/testCore";

const FEATURES = ["notes", "settings", "trash", "database", "workplaceMove"] as const;
const HIDDEN = { area: "ai_hidden" } as const;

test("AI に見せないノート: 親フォルダの下の _ai-hidden/<ノートのフォルダ名> に作り、読む・書く・名前を変える・フォルダを作る。ふつうのノートとは混ざらない", async () => {
  const { api, call, project, store, noteFake, bus } = setup({ features: FEATURES });
  const events: BusEvent[] = [];
  bus.subscribe((e) => events.push(e));
  const params = { projectId: project.id };
  // 読むだけではフォルダ名を決めず、まだなければ空
  const empty = (await api("GET /api/projects/:projectId/notes", { params, query: HIDDEN })).body;
  assert.equal(empty.dir, path.join(noteFake.defaultDir, "_ai-hidden", project.name));
  assert.equal(empty.exists, false);
  assert.equal(store.projects.get(project.id)?.note_folder, null);

  assert.equal((await api("POST /api/projects/:projectId/notes", { params, body: { path: "鍵", dir: true, ...HIDDEN } })).status, 201);
  assert.equal((await api("POST /api/projects/:projectId/notes", { params, body: { path: "鍵/銀行.md", content: "暗証\n", ...HIDDEN } })).status, 201);
  assert.equal(store.projects.get(project.id)?.note_folder, project.name);
  assert.equal(fs.readFileSync(path.join(noteFake.defaultDir, "_ai-hidden", project.name, "鍵", "銀行.md"), "utf8"), "暗証\n");
  // 外・隠しファイルはふつうのノートと同じく 400
  assert.equal((await api("POST /api/projects/:projectId/notes", { params, body: { path: "../外.md", ...HIDDEN } })).status, 400);

  const read = (await api("GET /api/projects/:projectId/note", { params, query: { path: "鍵/銀行.md", ...HIDDEN } })).body;
  assert.equal(read.content, "暗証\n");
  assert.equal((await api("PUT /api/projects/:projectId/note", { params, body: { path: "鍵/銀行.md", content: "変えた\n", base_hash: read.hash, ...HIDDEN } })).status, 200);
  assert.deepEqual((await api("POST /api/projects/:projectId/notes/move", { params, body: { from: "鍵/銀行.md", to: "鍵/口座.md", ...HIDDEN } })).body, { path: "鍵/口座.md" });
  const list = (await api("GET /api/projects/:projectId/notes", { params, query: HIDDEN })).body;
  assert.deepEqual(list.entries.map((e) => [e.path, e.dir]), [["鍵", true], ["鍵/口座.md", false]]);
  // 知らせには置き場が付く（画面がふつうのノートと取り違えない）
  assert.ok(events.some((e) => e.type === "notes" && e.area === "ai_hidden" && e.moved?.to === "鍵/口座.md"));
  assert.ok(!events.some((e) => e.type === "notes" && e.area === undefined));

  // ふつうのノートの一覧・中身には出ない（省けば notes）
  assert.equal((await api("GET /api/projects/:projectId/notes", { params })).body.exists, false);
  assert.equal((await api("GET /api/projects/:projectId/note", { params, query: { path: "鍵/口座.md" } })).status, 404);
  assert.equal((await api("GET /api/projects/:projectId/note", { params, query: { path: "鍵/口座.md", area: "notes" } })).status, 404);

  // ノートのチャットは作れない（409）・ほかのプロジェクトへは動かせない（400）
  assert.equal((await api("POST /api/projects/:projectId/note/chat", { params, body: { path: "鍵/口座.md", text: "読んで", ...HIDDEN } })).status, 409);
  assert.equal(store.chats.list().length, 0);
  const other = store.projects.create({ name: "ほか", repo_path: tempDir(), provider: "claude" });
  assert.equal((await api("POST /api/projects/:projectId/notes/move", { params, body: { from: "鍵/口座.md", to: "口座.md", to_project_id: other.id, ...HIDDEN } })).status, 400);
  // 知らない置き場は 400
  assert.equal((await call("GET", `/api/projects/${project.id}/notes?area=public`)).status, 400);
});

test("AI に見せないノート: 親フォルダ（notes_dir）を変えるとついていき、場所が変わったと置き場付きで知らせる", async () => {
  const { api, call, project, bus } = setup({ features: FEATURES });
  const params = { projectId: project.id };
  await api("POST /api/projects/:projectId/notes", { params, body: { path: "a.md", ...HIDDEN } });
  const events: BusEvent[] = [];
  bus.subscribe((e) => events.push(e));
  const root = tempDir();
  await call("PUT", "/api/settings", { notes_dir: root });
  assert.equal((await api("GET /api/projects/:projectId/notes", { params, query: HIDDEN })).body.dir, path.join(root, "_ai-hidden", project.name));
  assert.ok(events.some((e) => e.type === "notes" && e.project_id === project.id && e.path === null && e.area === "ai_hidden"));
});

test("AI に見せないノート: 共通の分は _ai-hidden/_common。別の場所（note_dir）のプロジェクトもフォルダ名を決め、ほかと重ねない。_ai-hidden はノートのフォルダ名にならない", async () => {
  const { api, store, noteFake, notes } = setup({ features: FEATURES });
  await notes.syncCommon();
  const common = store.projects.list().find((p) => p.kind === "common")!;
  await api("POST /api/projects/:projectId/notes", { params: { projectId: common.id }, body: { path: "共通.md", ...HIDDEN } });
  assert.ok(fs.existsSync(path.join(noteFake.defaultDir, "_ai-hidden", "_common", "共通.md")));
  assert.equal(store.projects.get(common.id)?.note_folder, null);

  // 同じ名前のプロジェクトのうち、別の場所を指すほうは「名前-2」（AI に見せないノートのフォルダが重ならない）
  const first = store.projects.create({ name: "app", repo_path: tempDir(), provider: "claude" });
  await api("POST /api/projects/:projectId/notes", { params: { projectId: first.id }, body: { path: "a.md" } });
  const own = store.projects.create({ name: "app", repo_path: tempDir(), provider: "claude" });
  store.projects.update(own.id, { note_dir: tempDir() });
  await api("POST /api/projects/:projectId/notes", { params: { projectId: own.id }, body: { path: "b.md", ...HIDDEN } });
  assert.equal(store.projects.get(own.id)?.note_folder, "app-2");
  assert.ok(fs.existsSync(path.join(noteFake.defaultDir, "_ai-hidden", "app-2", "b.md")));
  // ふつうのノートは別の場所のまま
  assert.equal((await api("GET /api/projects/:projectId/notes", { params: { projectId: own.id } })).body.dir, store.projects.get(own.id)?.note_dir);

  const named = store.projects.create({ name: "_ai-hidden", repo_path: tempDir(), provider: "claude" });
  await api("POST /api/projects/:projectId/notes", { params: { projectId: named.id }, body: { path: "c.md" } });
  assert.equal(store.projects.get(named.id)?.note_folder, "_ai-hidden-2");
});

test("AI に見せないノート: _ai-hidden が AI に渡す場所（ノートのフォルダ・プロジェクトのフォルダ）と重なれば、使えない理由を返し、API は 409", async () => {
  const { api, project, store, noteFake } = setup({ features: FEATURES });
  const params = { projectId: project.id };
  assert.equal((await api("GET /api/notes/defaults")).body.ai_hidden_unavailable, null);
  await api("POST /api/projects/:projectId/notes", { params, body: { path: "a.md", ...HIDDEN } });

  // ノートのフォルダを親フォルダそのものにすると、_ai-hidden がそのプロジェクトのノートのフォルダの中に入る
  fs.mkdirSync(noteFake.defaultDir, { recursive: true });
  store.projects.update(project.id, { note_dir: noteFake.defaultDir });
  const unavailable = (await api("GET /api/notes/defaults")).body.ai_hidden_unavailable;
  assert.equal(unavailable?.project_id, project.id);
  assert.match(unavailable?.message ?? "", /AI に見せないノート/);
  for (const res of [
    await api("GET /api/projects/:projectId/notes", { params, query: HIDDEN }),
    await api("GET /api/projects/:projectId/note", { params, query: { path: "a.md", ...HIDDEN } }),
    await api("POST /api/projects/:projectId/notes", { params, body: { path: "b.md", ...HIDDEN } }),
  ]) {
    assert.equal(res.status, 409);
  }
  // ふつうのノートはそのまま使える
  assert.equal((await api("GET /api/projects/:projectId/notes", { params })).status, 200);
  store.projects.update(project.id, { note_dir: null });
  assert.equal((await api("GET /api/notes/defaults")).body.ai_hidden_unavailable, null);

  // プロジェクトのフォルダが _ai-hidden の中にあっても使えない（そのプロジェクトの AI の読みを守りが断ってしまう）
  const inside = path.join(noteFake.defaultDir, "_ai-hidden", "作業");
  fs.mkdirSync(inside, { recursive: true });
  const nested = store.projects.create({ name: "中", repo_path: fs.realpathSync(inside), provider: "claude" });
  assert.equal((await api("GET /api/notes/defaults")).body.ai_hidden_unavailable?.project_id, nested.id);
});

test("AI に見せないノート: 人の検索には置き場付きで出す（使えないときは探さない）", async () => {
  const { api, project, store, noteFake } = setup({ features: FEATURES });
  const params = { projectId: project.id };
  await api("POST /api/projects/:projectId/notes", { params, body: { path: "ふつう.md", content: "合言葉\n" } });
  await api("POST /api/projects/:projectId/notes", { params, body: { path: "秘密.md", content: "合言葉は山\n", ...HIDDEN } });
  const hits = async () => (await api("GET /api/notes/search", { query: { q: "合言葉" } })).body.hits.map((h) => [h.area, h.path]).sort();
  assert.deepEqual(await hits(), [["ai_hidden", "秘密.md"], ["notes", "ふつう.md"]]);
  fs.mkdirSync(noteFake.defaultDir, { recursive: true });
  const other = store.projects.create({ name: "親", repo_path: tempDir(), provider: "claude" });
  store.projects.update(other.id, { note_dir: noteFake.defaultDir });
  assert.ok(!(await hits()).some(([area]) => area === "ai_hidden"));
});

test("AI に見せないノート: 一覧を読んだあとの外からの変更を、置き場付きで知らせる", async () => {
  const watcher = new EventEmitter() as fs.FSWatcher;
  watcher.close = () => {};
  watcher.unref = () => watcher;
  const watch = vi.spyOn(fs, "watch").mockReturnValue(watcher);
  try {
    const { api, project, bus } = setup({ features: FEATURES });
    const params = { projectId: project.id };
    await api("POST /api/projects/:projectId/notes", { params, body: { path: "初め.md", ...HIDDEN } });
    const list = (await api("GET /api/projects/:projectId/notes", { params, query: HIDDEN })).body;
    assert.ok(watch.mock.calls.some(([dir]) => dir === list.dir));
    const events: BusEvent[] = [];
    bus.subscribe((e) => events.push(e));
    fs.writeFileSync(path.join(list.dir, "外から.md"), "x");
    watcher.emit("change", "rename", "外から.md");
    await until(() => events.some((e) => e.type === "notes" && e.path === "外から.md" && e.area === "ai_hidden"));
  } finally {
    watch.mockRestore();
  }
});
