// API のテスト: AI に見せないノート（置き場 area = ai_hidden。データのフォルダの下の _ai-hidden/<ノートのフォルダ名>・共通は _ai-hidden/_common・保存先を変えても動かない・
// AI に渡す場所と重なれば使えない・一覧・読む・書く・作る・名前の変更・フォルダ・見張り・検索・ノートのチャットは作れない）
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { EventEmitter } from "node:events";
import { test, vi } from "vitest";
import type { BusEvent } from "@shared/foundation/contract";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { AUTH, setup } from "@/app/core/testing/testServer";
import { until } from "@/app/core/testing/testCore";
import { chatOf } from "@/features/chat/core/testing";

const FEATURES = ["notes", "settings", "trash", "database", "workplaceMove"] as const;
const HIDDEN = { area: "ai_hidden" } as const;

test("AI に見せないノート: データのフォルダの下の _ai-hidden/<ノートのフォルダ名> に作り、読む・書く・名前を変える・フォルダを作る。ふつうのノートとは混ざらない", async () => {
  const { api, call, project, store, k, bus } = setup({ features: FEATURES });
  const hiddenRoot = path.join(k.paths.dataDir, "_ai-hidden");
  const events: BusEvent[] = [];
  bus.subscribe((e) => events.push(e));
  const params = { projectId: project.id };
  // 読むだけではフォルダ名を決めず、まだなければ空
  const empty = (await api("GET /api/projects/:projectId/notes", { params, query: HIDDEN })).body;
  assert.equal(empty.dir, path.join(hiddenRoot, project.name));
  assert.equal(empty.exists, false);
  assert.equal(store.projects.get(project.id)?.note_folder, null);

  assert.equal((await api("POST /api/projects/:projectId/notes", { params, body: { path: "鍵", dir: true, ...HIDDEN } })).status, 201);
  assert.equal((await api("POST /api/projects/:projectId/notes", { params, body: { path: "鍵/銀行.md", content: "暗証\n", ...HIDDEN } })).status, 201);
  assert.equal(store.projects.get(project.id)?.note_folder, project.name);
  assert.equal(fs.readFileSync(path.join(hiddenRoot, project.name, "鍵", "銀行.md"), "utf8"), "暗証\n");
  // 外・隠しファイルはふつうのノートと同じく 400
  assert.equal((await api("POST /api/projects/:projectId/notes", { params, body: { path: "../外.md", ...HIDDEN } })).status, 400);

  const read = (await api("GET /api/projects/:projectId/note", { params, query: { path: "鍵/銀行.md", ...HIDDEN } })).body;
  assert.equal(read.content, "暗証\n");
  assert.equal((await api("PUT /api/projects/:projectId/note", { params, body: { path: "鍵/銀行.md", content: "変えた\n", base_hash: read.hash, ...HIDDEN } })).status, 200);
  assert.deepEqual((await api("POST /api/projects/:projectId/notes/move", { params, body: { from: "鍵/銀行.md", to: "鍵/アカウント.md", ...HIDDEN } })).body, { path: "鍵/アカウント.md" });
  const list = (await api("GET /api/projects/:projectId/notes", { params, query: HIDDEN })).body;
  assert.deepEqual(list.entries.map((e) => [e.path, e.dir]), [["鍵", true], ["鍵/アカウント.md", false]]);
  // 知らせには置き場が付く（画面がふつうのノートと取り違えない）
  assert.ok(events.some((e) => e.type === "notes" && e.area === "ai_hidden" && e.moved?.to === "鍵/アカウント.md"));
  assert.ok(!events.some((e) => e.type === "notes" && e.area === undefined));

  // ふつうのノートの一覧・中身には出ない（省けば notes）
  assert.equal((await api("GET /api/projects/:projectId/notes", { params })).body.exists, false);
  assert.equal((await api("GET /api/projects/:projectId/note", { params, query: { path: "鍵/アカウント.md" } })).status, 404);
  assert.equal((await api("GET /api/projects/:projectId/note", { params, query: { path: "鍵/アカウント.md", area: "notes" } })).status, 404);

  // ノートのチャットは作れない（409）・ほかのプロジェクトへは動かせない（400）
  assert.equal((await api("POST /api/projects/:projectId/note/chat", { params, body: { path: "鍵/アカウント.md", text: "読んで", ...HIDDEN } })).status, 409);
  assert.equal(store.chats.list().length, 0);
  const other = store.projects.create({ name: "ほか", repo_path: tempDir(), provider: "claude" });
  assert.equal((await api("POST /api/projects/:projectId/notes/move", { params, body: { from: "鍵/アカウント.md", to: "アカウント.md", to_project_id: other.id, ...HIDDEN } })).status, 400);
  // 知らない置き場は 400
  assert.equal((await call("GET", `/api/projects/${project.id}/notes?area=public`)).status, 400);
});

test("AI に見せないノート: ノートの保存先（notes_dir）を変えても場所は動かず、チャットの AI には渡さず読ませない（古い場所が守りの外に出ない）", async () => {
  const { api, call, project, k, provider } = setup({ features: [...FEATURES, "guard"] });
  const params = { projectId: project.id };
  await api("POST /api/projects/:projectId/notes", { params, body: { path: "a.md", content: "秘密\n", ...HIDDEN } });
  const dir = path.join(k.paths.dataDir, "_ai-hidden", project.name);
  await call("PUT", "/api/settings", { notes_dir: tempDir() });
  assert.equal((await api("GET /api/projects/:projectId/notes", { params, query: HIDDEN })).body.dir, dir);
  assert.equal((await api("GET /api/projects/:projectId/note", { params, query: { path: "a.md", ...HIDDEN } })).body.content, "秘密\n");
  // チャットの実行: 読める場所・システムプロンプトに出さず、門が読みを断る
  const chat = (await api("POST /api/projects/:projectId/chats", { params, body: { text: "見て" } })).body;
  await until(async () => (await chatOf({ call }, chat.id)).status === "completed");
  assert.ok(!provider.lastDirs.some((d) => d.includes("_ai-hidden")));
  assert.ok(!provider.lastSystemPrompt.includes("_ai-hidden"));
  assert.equal((await provider.lastGate?.guardRead(path.join(dir, "a.md")))?.allow, false);
});

test("AI に見せないノート: 共通の分は _ai-hidden/_common。別の場所（note_dir）のプロジェクトもフォルダ名を決め、ほかと重ねない", async () => {
  const { api, store, k, notes } = setup({ features: FEATURES });
  const hiddenRoot = path.join(k.paths.dataDir, "_ai-hidden");
  await notes.syncCommon();
  const common = store.projects.list().find((p) => p.kind === "common")!;
  await api("POST /api/projects/:projectId/notes", { params: { projectId: common.id }, body: { path: "共通.md", ...HIDDEN } });
  assert.ok(fs.existsSync(path.join(hiddenRoot, "_common", "共通.md")));
  assert.equal(store.projects.get(common.id)?.note_folder, null);

  // 同じ名前のプロジェクトのうち、別の場所を指すほうは「名前-2」（AI に見せないノートのフォルダが重ならない）
  const first = store.projects.create({ name: "app", repo_path: tempDir(), provider: "claude" });
  await api("POST /api/projects/:projectId/notes", { params: { projectId: first.id }, body: { path: "a.md" } });
  const own = store.projects.create({ name: "app", repo_path: tempDir(), provider: "claude" });
  store.projects.update(own.id, { note_dir: tempDir() });
  await api("POST /api/projects/:projectId/notes", { params: { projectId: own.id }, body: { path: "b.md", ...HIDDEN } });
  assert.equal(store.projects.get(own.id)?.note_folder, "app-2");
  assert.ok(fs.existsSync(path.join(hiddenRoot, "app-2", "b.md")));
  // ふつうのノートは別の場所のまま
  assert.equal((await api("GET /api/projects/:projectId/notes", { params: { projectId: own.id } })).body.dir, store.projects.get(own.id)?.note_dir);
});

test("AI に見せないノート: _ai-hidden が AI に渡す場所（ノートのフォルダ・プロジェクトのフォルダ）と重なれば、使えない理由を返し、API は 409", async () => {
  const { api, project, store, k } = setup({ features: FEATURES });
  const params = { projectId: project.id };
  assert.equal((await api("GET /api/notes/defaults")).body.ai_hidden_unavailable, null);
  await api("POST /api/projects/:projectId/notes", { params, body: { path: "a.md", ...HIDDEN } });

  // ノートのフォルダをデータのフォルダそのものにすると、_ai-hidden がそのプロジェクトのノートのフォルダの中に入る
  store.projects.update(project.id, { note_dir: k.paths.dataDir });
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
  const inside = path.join(k.paths.dataDir, "_ai-hidden", "作業");
  fs.mkdirSync(inside, { recursive: true });
  const nested = store.projects.create({ name: "中", repo_path: fs.realpathSync(inside), provider: "claude" });
  assert.equal((await api("GET /api/notes/defaults")).body.ai_hidden_unavailable?.project_id, nested.id);
});

test("AI に見せないノート: 人の検索には置き場付きで出す（使えないときは探さない）", async () => {
  const { api, project, store, k } = setup({ features: FEATURES });
  const params = { projectId: project.id };
  await api("POST /api/projects/:projectId/notes", { params, body: { path: "ふつう.md", content: "合言葉\n" } });
  await api("POST /api/projects/:projectId/notes", { params, body: { path: "秘密.md", content: "合言葉は山\n", ...HIDDEN } });
  const hits = async () => (await api("GET /api/notes/search", { query: { q: "合言葉" } })).body.hits.map((h) => [h.area, h.path]).sort();
  assert.deepEqual(await hits(), [["ai_hidden", "秘密.md"], ["notes", "ふつう.md"]]);
  const other = store.projects.create({ name: "データ", repo_path: tempDir(), provider: "claude" });
  store.projects.update(other.id, { note_dir: k.paths.dataDir });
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

test("AI に見せないノート: ゴミ箱に入れると AI に読ませない別の置き場に 3 日置き（一覧の種類は ai_hidden_note）、戻すと元の場所、3 日で消える", async () => {
  const { api, call, project, k, trashBin, trashClock, bus, provider } = setup({ features: [...FEATURES, "guard"] });
  const params = { projectId: project.id };
  const hiddenRoot = path.join(k.paths.dataDir, "_ai-hidden");
  const place = path.join(hiddenRoot, ".trash");
  await api("POST /api/projects/:projectId/notes", { params, body: { path: "鍵/銀行.md", content: "暗証\n", ...HIDDEN } });
  // 同じパスのふつうのノートは残る
  await api("POST /api/projects/:projectId/notes", { params, body: { path: "鍵/銀行.md", content: "ふつう\n" } });
  const events: BusEvent[] = [];
  bus.subscribe((e) => events.push(e));

  const res = await api("DELETE /api/projects/:projectId/note", { params, query: { path: "鍵/銀行.md", ...HIDDEN } });
  assert.equal(res.status, 200);
  const id = res.body.trash_id;
  // 元の場所は実体のパスで覚える
  const origin = path.join(fs.realpathSync(hiddenRoot), project.name, "鍵", "銀行.md");
  assert.equal(fs.existsSync(origin), false);
  assert.equal(fs.readFileSync(path.join(place, id, "item", "銀行.md"), "utf8"), "暗証\n");
  // Kickoff のゴミ箱の置き場（AI の kickoff-trash が書ける）には入れない
  assert.equal(fs.existsSync(path.join(trashBin.dir, id)), false);
  assert.equal((await api("GET /api/projects/:projectId/note", { params, query: { path: "鍵/銀行.md" } })).body.content, "ふつう\n");
  assert.ok(events.some((e) => e.type === "notes" && e.area === "ai_hidden" && e.trashed === "鍵/銀行.md"));
  const listed = (await api("GET /api/projects/:projectId/trash", { params })).body.find((item) => item.id === id);
  assert.deepEqual([listed?.kind, listed?.origin], ["ai_hidden_note", origin]);

  // ゴミ箱の置き場も、チャットの AI には読ませない
  const chat = (await api("POST /api/projects/:projectId/chats", { params, body: { text: "見て" } })).body;
  await until(async () => (await chatOf({ call }, chat.id)).status === "completed");
  assert.equal((await provider.lastGate?.guardRead(path.join(place, id, "item", "銀行.md")))?.allow, false);

  // 戻すと元の場所へ（画面に置き場付きで知らせる）
  events.length = 0;
  assert.equal((await api("POST /api/trash/:itemId/restore", { params: { itemId: id }, body: {} })).body.path, origin);
  assert.equal(fs.readFileSync(origin, "utf8"), "暗証\n");
  assert.equal(fs.existsSync(path.join(place, id)), false);
  assert.ok(events.some((e) => e.type === "notes" && e.area === "ai_hidden" && e.project_id === project.id));

  // 3 日たつと置き場ごと消える
  const again = (await api("DELETE /api/projects/:projectId/note", { params, query: { path: "鍵", ...HIDDEN } })).body.trash_id;
  assert.ok(fs.existsSync(path.join(place, again, "item", "鍵", "銀行.md")));
  trashClock.now += 3 * 24 * 60 * 60 * 1000 + 1;
  await trashBin.sweep();
  assert.equal(fs.existsSync(path.join(place, again)), false);
  assert.equal((await api("GET /api/projects/:projectId/trash", { params })).body.some((item) => item.id === again), false);
});

test("AI に見せないノート: HTML のノートが読むファイルは別のルート（…/note/ai-hidden/file/*）で、ふつうのノートのルートからは読めない", async () => {
  const { app, api, project } = setup({ features: FEATURES });
  const params = { projectId: project.id };
  await api("POST /api/projects/:projectId/notes", { params, body: { path: "資料/見た目.css", content: "body { color: red }", ...HIDDEN } });
  const get = (prefix: string) => app.request(`/api/projects/${project.id}/${prefix}/${encodeURIComponent("資料")}/${encodeURIComponent("見た目.css")}`, { headers: AUTH });
  const css = await get("note/ai-hidden/file");
  assert.equal(css.status, 200);
  assert.equal(css.headers.get("content-security-policy"), "sandbox");
  assert.equal(await css.text(), "body { color: red }");
  assert.equal((await get("note/file")).status, 404);
});

test("AI に見せないノート: 写しの添付は断り（409）、元の場所が _ai-hidden の中（ゴミ箱の置き場・リンクも）のファイルの添付も断る。ふつうのノート・外のファイルは添付できる", async () => {
  const { app, api, project, k } = setup({ features: [...FEATURES, "attachments"] });
  const params = { projectId: project.id };
  await api("POST /api/projects/:projectId/notes", { params, body: { path: "鍵.md", content: "暗証\n", ...HIDDEN } });
  await api("POST /api/projects/:projectId/notes", { params, body: { path: "鍵.md", content: "ふつう\n" } });
  assert.equal((await api("POST /api/projects/:projectId/note/snapshot", { params, body: { path: "鍵.md", ...HIDDEN } })).status, 409);
  assert.equal((await api("POST /api/projects/:projectId/note/snapshot", { params, body: { path: "鍵.md" } })).status, 201);

  const upload = (source: string | null) => {
    const form = new FormData();
    form.append("file", new File(["暗証"], "鍵.md", { type: "text/markdown" }));
    if (source !== null) form.append("source_path", source);
    return app.request("/api/uploads", { method: "POST", headers: AUTH, body: form });
  };
  const hiddenRoot = path.join(k.paths.dataDir, "_ai-hidden");
  const denied = await upload(path.join(hiddenRoot, project.name, "鍵.md"));
  assert.equal(denied.status, 409);
  assert.match(((await denied.json()) as { error: string }).error, /AI に見せないノートは、チャットに添付できません/);
  assert.equal((await upload(path.join(hiddenRoot, ".trash", "x", "鍵.md"))).status, 409);
  // リンクで別の名前を付けても、実体で比べて断る
  const link = path.join(tempDir(), "リンク");
  fs.symlinkSync(path.join(hiddenRoot, project.name), link);
  assert.equal((await upload(path.join(link, "鍵.md"))).status, 409);
  // 元の場所が分からない（ブラウザ・貼り付け）・外のファイルは添付できる
  assert.equal((await upload(null)).status, 201);
  assert.equal((await upload(path.join(tempDir(), "外.md"))).status, 201);
});
