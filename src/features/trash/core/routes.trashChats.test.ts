// API のテスト: プロジェクトのゴミ箱・どのチャットも使っていない会話記録（共通の準備は testing/testServer.ts）
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "vitest";
import { TRASH_KEEP_MS} from "@shared/trash/types";
import { setup } from "@/app/core/testing/testServer";
import { tempDir } from "@/foundation/core/testing/tempDir";

test("プロジェクトのゴミ箱: 消すとチャットごと一覧から外れ、同じフォルダの登録は戻すよう断る。戻すとチャットも戻り、3 日たてば本当に消える", async () => {
  const { call, api, store, trashBin, trashClock, provider } = setup({ features: ["trash", "chat", "projects", "notes"] });
  const repo = tempDir();
  const project = (await api("POST /api/projects/import", { body: { path: repo, name: "消す", provider: "claude" } })).body;
  const chat = store.chats.create({ project_id: project.id, provider: "claude", title: "中のチャット", status: "completed" });
  store.events.add(chat.id, { type: "init", session_id: "sess-p" });
  const snippet = store.snippets.create({ scope: { all_projects: false, project_ids: [project.id], project_group_ids: [] }, label: "このプロジェクトだけ", text: "本文" });
  const noteFolder = store.projects.update(project.id, { note_folder: "消す" }).note_folder;

  const removed = await api("DELETE /api/projects/:projectId", { params: { projectId: project.id } });
  assert.equal(removed.status, 200);
  // ゴミ箱にある間は、そのプロジェクトだけの定型文も一覧から外れる
  assert.ok(!((await api("GET /api/snippets")).body as { id: number }[]).some((s) => s.id === snippet.id));
  // 新しいプロジェクトのノートのフォルダは、ゴミ箱のプロジェクトのフォルダ名と重ねない（戻したときに同じフォルダを指さないように）
  const other = (await api("POST /api/projects/import", { body: { path: tempDir(), name: "消す", provider: "claude", note_folder: "消す" } })).body;
  assert.notEqual(store.projects.get(other.id)?.note_folder, noteFolder);
  assert.equal(store.projects.get(project.id), undefined);
  assert.equal(store.chats.get(chat.id), undefined);
  assert.ok(!((await api("GET /api/projects")).body as { id: number }[]).some((p) => p.id === project.id));
  const listed = (await api("GET /api/trash/projects")).body;
  assert.deepEqual(listed.map((i) => [i.id, i.label]), [[removed.body.trash_id, "消す"]]);
  // 同じフォルダをもう一度取り込もうとしたら、ゴミ箱から戻すよう断る
  const again = await call("POST", "/api/projects/import", { path: repo, name: "もう一度", provider: "claude" });
  assert.equal(again.status, 409);
  assert.match(again.body.error, /ゴミ箱/);

  await api("POST /api/trash/:itemId/restore", { params: { itemId: removed.body.trash_id }, body: {} });
  assert.equal(store.projects.get(project.id)?.name, "消す");
  assert.equal(store.chats.get(chat.id)?.title, "中のチャット");
  assert.ok(((await api("GET /api/snippets")).body as { id: number }[]).some((s) => s.id === snippet.id));

  await api("DELETE /api/projects/:projectId", { params: { projectId: project.id } });
  trashClock.now += TRASH_KEEP_MS + 60_000;
  await trashBin.sweep();
  assert.equal(store.projects.trashed().length, 0);
  assert.deepEqual(provider.discarded.at(-1)?.sessionIds, ["sess-p"]);
  assert.deepEqual((await api("GET /api/trash/projects")).body, []);
  // 本当に消えたら、同じフォルダをまた取り込める
  assert.equal((await api("POST /api/projects/import", { body: { path: repo, name: "新しく", provider: "claude" } })).status, 201);
});

test("どのチャットも使っていない会話記録: 一覧（チャットが使うもの・Kickoff が覚えたものは除く）と、選んだものをゴミ箱へ（作業フォルダのプロジェクトに出る。外のものはプロジェクトのない一覧へ）", async () => {
  const { api, project, store, provider } = setup({ features: ["trash", "chat", "projects", "notes"] });
  const dir = tempDir();
  const file = (id: string) => {
    const p = path.join(dir, `${id}.jsonl`);
    fs.writeFileSync(p, "{}\n");
    return p;
  };
  const ids = { used: "11111111-1111-4111-8111-111111111111", mine: "22222222-2222-4222-8222-222222222222", orphan: "33333333-3333-4333-8333-333333333333", outside: "44444444-4444-4444-8444-444444444444" };
  const chat = store.chats.create({ project_id: project.id, title: "c", provider: "claude", status: "completed" });
  store.chats.update(chat.id, { session_id: ids.mine });
  store.chats.update(chat.id, { session_id: ids.used });
  const info = (id: string, cwd: string) => ({ sessionId: id, file: file(id), size: 3, modifiedAt: new Date().toISOString(), cwd, firstPrompt: "前のチャット" });
  provider.sessionFiles = [info(ids.used, project.repo_path), info(ids.mine, project.repo_path), info(ids.orphan, project.repo_path), info(ids.outside, "/somewhere/else")];

  const list = (await api("GET /api/orphan-sessions")).body as { session_id: string; project_id: number | null; kickoff_ask: boolean }[];
  assert.ok(list.every((s) => s.kickoff_ask === false));
  assert.deepEqual(
    list.map((s) => [s.session_id, s.project_id]),
    [
      [ids.orphan, project.id],
      [ids.outside, null],
    ],
  );
  // Kickoff の 1 回だけの問い合わせ（OS の一時フォルダで動かしたもの）には印を付ける
  const askId = "55555555-5555-4555-8555-555555555555";
  provider.sessionFiles = [...provider.sessionFiles, info(askId, os.tmpdir())];
  const withAsk = (await api("GET /api/orphan-sessions")).body as { session_id: string; kickoff_ask: boolean }[];
  assert.equal(withAsk.find((s) => s.session_id === askId)?.kickoff_ask, true);
  provider.sessionFiles = provider.sessionFiles.filter((f) => f.sessionId !== askId);
  const done = await api("POST /api/orphan-sessions/trash", { body: { session_ids: [ids.orphan, ids.outside, ids.used] } });
  assert.deepEqual(done.body, { trashed: 2 });
  assert.equal(fs.existsSync(path.join(dir, `${ids.orphan}.jsonl`)), false);
  assert.ok(fs.existsSync(path.join(dir, `${ids.used}.jsonl`)));
  const inProject = (await api("GET /api/projects/:projectId/trash", { params: { projectId: project.id } })).body;
  assert.deepEqual(inProject.map((i) => [i.kind, i.label]), [["session", "会話記録「前のチャット」"]]);
  const unassigned = (await api("GET /api/trash/unassigned")).body;
  assert.equal(unassigned.length, 1);
  assert.equal(unassigned[0].origin, path.join(dir, `${ids.outside}.jsonl`));
});


test("ゴミ箱と固定: チャットを選んで消すと固定も外れ、戻しても戻らない。プロジェクトごと・ノートごと消したものは、戻すと固定も戻る", async () => {
  const { api, project, store } = setup({ features: ["trash", "chat", "projects", "notes"] });
  const pinnedChat = (title: string, note_path: string | null = null) => {
    const { id } = store.chats.create({ project_id: project.id, provider: "claude", title, status: "completed", note_path });
    store.chats.setPinned(id, true);
    return id;
  };
  const restore = (itemId: string) => api("POST /api/trash/:itemId/restore", { params: { itemId }, body: {} });

  const picked = pinnedChat("選んで消す");
  await restore((await api("DELETE /api/chats/:chatId", { params: { chatId: picked } })).body.trash_id);
  assert.equal(store.chats.get(picked)?.pinned, false);

  await api("POST /api/projects/:projectId/notes", { params: { projectId: project.id }, body: { path: "案.md", content: "# 案" } });
  const ofNote = pinnedChat("ノートのチャット", "案.md");
  const { trash_id } = (await api("DELETE /api/projects/:projectId/note", { params: { projectId: project.id }, query: { path: "案.md" } })).body;
  assert.equal(store.chats.get(ofNote), undefined);
  await restore(trash_id);
  assert.equal(store.chats.get(ofNote)?.pinned, true);

  await restore((await api("DELETE /api/projects/:projectId", { params: { projectId: project.id } })).body.trash_id);
  assert.deepEqual([picked, ofNote].map((id) => store.chats.get(id)?.pinned), [false, true]);
});

/** 1 回では消しきれない数の記録があるチャットを、ゴミ箱に入れる */
async function trashBigChat(ctx: ReturnType<typeof setup>) {
  const { api, project, store } = ctx;
  const chat = store.chats.create({ project_id: project.id, provider: "claude", title: "長い会話", status: "completed" });
  for (let i = 0; i < 450; i++) store.events.add(chat.id, { type: "text", text: `発言 ${i}` });
  const { trash_id } = (await api("DELETE /api/chats/:chatId", { params: { chatId: chat.id } })).body;
  const left = () => (store.db.prepare("SELECT count(*) AS n FROM chat_events WHERE chat_id = ?").get(chat.id) as { n: number }).n;
  const rows = () => (store.db.prepare("SELECT count(*) AS n FROM chats WHERE id = ?").get(chat.id) as { n: number }).n;
  return { trash_id, left, rows };
}

test("完全に消す: 記録を少しずつ消し、途中のものは一覧に出さず、戻せない（409）。終わればチャットもゴミ箱の行も残らない", async () => {
  const ctx = setup({ features: ["trash", "chat", "projects", "notes"] });
  const { api, project, store, trashBin } = ctx;
  const { trash_id, left, rows } = await trashBigChat(ctx);
  const done = trashBin.purge(store.trash.get(trash_id)!);
  // ほかの処理へ順番を渡しているところ（まだ残っている）
  assert.equal(left(), 250);
  assert.equal((await api("POST /api/trash/:itemId/restore", { params: { itemId: trash_id }, body: {} })).status, 409);
  await done;
  assert.deepEqual([left(), rows(), store.trash.get(trash_id)], [0, 0, null]);
  assert.deepEqual((await api("GET /api/projects/:projectId/trash", { params: { projectId: project.id } })).body, []);
});

test("完全に消す: 終了で途中で止まったものは印が残り、3 日たっていなくても、次の片付けが続きから消す", async () => {
  const ctx = setup({ features: ["trash", "chat", "projects", "notes"] });
  const { api, project, store, trashBin } = ctx;
  const { trash_id, left, rows } = await trashBigChat(ctx);
  // 前の起動が、記録の一部を消したところで落ちた形
  store.trash.startPurge(trash_id, "2026-12-01T00:00:00.000Z");
  assert.equal(store.events.purgeBatch(store.trash.get(trash_id)!.chat_id!), true);
  assert.equal(left(), 250);
  assert.deepEqual((await api("GET /api/projects/:projectId/trash", { params: { projectId: project.id } })).body, []);
  assert.equal((await api("GET /api/trash/:itemId", { params: { itemId: trash_id } })).status, 404);
  assert.equal((await api("POST /api/trash/:itemId/restore", { params: { itemId: trash_id }, body: {} })).status, 409);
  await trashBin.sweep();
  assert.deepEqual([left(), rows(), store.trash.get(trash_id)], [0, 0, null]);
});

test("完全に消す: アプリの終了では、いまの 1 回分で止まり、チャットとゴミ箱の行を残す", async () => {
  const ctx = setup({ features: ["trash", "chat", "projects", "notes"] });
  const { store, trashBin } = ctx;
  const { trash_id, left, rows } = await trashBigChat(ctx);
  const stopped = assert.rejects(trashBin.purge(store.trash.get(trash_id)!), { name: "AbortError" });
  trashBin.close();
  await stopped;
  assert.deepEqual([left(), rows()], [250, 1]);
  assert.notEqual(store.trash.get(trash_id)?.purge_started_at, null);
});

/** 祖父母・親・子を、子 → 親 → 祖父母の順に別々にゴミ箱へ入れる（ゴミ箱には 3 行で並ぶ） */
async function trashFamilyApart(ctx: ReturnType<typeof setup>) {
  const { api, project, store } = ctx;
  const make = (title: string, parent: number | null) => {
    const { id } = store.chats.create({ project_id: project.id, provider: "claude", title, status: "completed", parent_chat_id: parent });
    store.events.add(id, { type: "init", session_id: `sess-${title}` });
    return id;
  };
  const top = make("祖父母", null);
  const middle = make("親", top);
  const chats = [top, middle, make("子", middle)];
  const items: string[] = [];
  for (const chatId of chats.toReversed()) items.unshift((await api("DELETE /api/chats/:chatId", { params: { chatId } })).body.trash_id);
  const listed = async () => (await api("GET /api/projects/:projectId/trash", { params: { projectId: project.id } })).body;
  const nested = async () => new Map((await listed()).map((i) => [i.id, i.nested_chats]));
  const left = () => (store.db.prepare("SELECT count(*) AS n FROM chats WHERE project_id = ?").get(project.id) as { n: number }).n;
  return { items, chats, listed, nested, left };
}

test("完全に消す: 親を消すと、先に別の行でゴミ箱に入れた子も孫も、その行・会話記録ごと消える。消す前に数を返す", async () => {
  const ctx = setup({ features: ["trash", "chat", "projects", "notes"] });
  const { items, listed, nested, left } = await trashFamilyApart(ctx);
  const counts = await nested();
  assert.deepEqual(items.map((id) => counts.get(id)), [2, 1, 0]);
  assert.equal((await ctx.api("DELETE /api/trash/:itemId", { params: { itemId: items[0] } })).status, 200);
  assert.deepEqual([await listed(), left()], [[], 0]);
  assert.deepEqual(ctx.provider.discarded.flatMap((d) => d.sessionIds).sort(), ["sess-子", "sess-祖父母", "sess-親"].sort());
});

test("完全に消す: 子を先に元に戻せば、親を消しても残る（親のないチャットになる）", async () => {
  const ctx = setup({ features: ["trash", "chat", "projects", "notes"] });
  const { items, chats, nested, left } = await trashFamilyApart(ctx);
  await ctx.api("POST /api/trash/:itemId/restore", { params: { itemId: items[2] }, body: {} });
  assert.equal((await nested()).get(items[0]), 1);
  await ctx.api("DELETE /api/trash/:itemId", { params: { itemId: items[0] } });
  assert.equal(left(), 1);
  assert.equal(ctx.store.chats.get(chats[2])?.parent_chat_id, null);
});

test("完全に消す: まとめて消すと、親と一緒に消えた子の行も数える。消している途中は子も戻せず、終了で止まったら、親にも子にも印が残る", async () => {
  const ctx = setup({ features: ["trash", "chat", "projects", "notes"] });
  const { api, store, trashBin } = ctx;
  const all = await trashFamilyApart(ctx);
  assert.deepEqual((await api("POST /api/trash/purge", { body: { ids: all.items } })).body, { purged: 3, released: 0, kept: [] });

  const { items, chats, left } = await trashFamilyApart(ctx);
  for (let i = 0; i < 450; i++) store.events.add(chats[2], { type: "text", text: `発言 ${i}` });
  const done = trashBin.purge(store.trash.get(items[0])!);
  // 子の記録を消している途中。親も子も、もう戻せない
  for (const itemId of items) assert.equal((await api("POST /api/trash/:itemId/restore", { params: { itemId }, body: {} })).status, 409);
  await done;
  assert.deepEqual([left(), items.map((id) => store.trash.get(id))], [0, [null, null, null]]);

  const again = await trashFamilyApart(ctx);
  for (let i = 0; i < 450; i++) store.events.add(again.chats[2], { type: "text", text: `発言 ${i}` });
  const stopped = assert.rejects(trashBin.purge(store.trash.get(again.items[0])!), { name: "AbortError" });
  trashBin.close();
  await stopped;
  assert.ok(again.items.every((id) => store.trash.get(id)?.purge_started_at));
});
