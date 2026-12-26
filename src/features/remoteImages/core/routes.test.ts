// API のテスト: チャット欄の外の画像（表示を許可したホスト・許可したホストの画像・分岐で写す・本当に消すと片付く。共通の準備は testing/testServer.ts）
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import type { BusEvent } from "@shared/foundation/contract";
import { AUTH, setup } from "@/app/core/testing/testServer";
import { checkStorage, measureStorage, removeFromStorage } from "@/features/storage/core/testing";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { remoteImageCacheDir } from "@/features/remoteImages/core/index";
import { eventsOf, sendAndWait } from "@/features/chat/core/testing";

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);

/** チャットを 1 つ作って作業の終わりまで待つ */
const doneChat = (ctx: ReturnType<typeof setup>) => sendAndWait(ctx, { projectId: ctx.project.id, text: "画像を見せて" });

const imageUrl = (chatId: number, url: string) => `/api/chats/${chatId}/remote-image?url=${encodeURIComponent(url)}`;

test("表示を許可したホスト: 許可・一覧・取り消し（小文字にそろえ、変わるたびに chat_image_hosts を知らせる）", async () => {
  const ctx = setup({ features: ["remoteImages"] });
  const { api, bus } = ctx;
  const chatId = await doneChat(ctx);
  const events: BusEvent[] = [];
  bus.subscribe((e) => events.push(e));

  assert.deepEqual((await api("GET /api/chats/:chatId/image-hosts", { params: { chatId: chatId } })).body, { hosts: [] });
  const allowed = await api("PUT /api/chats/:chatId/image-hosts", { params: { chatId: chatId }, body: { host: "Example.COM" } });
  assert.equal(allowed.status, 200);
  assert.deepEqual(allowed.body.hosts.map((h: { host: string }) => h.host), ["example.com"]);
  // 2 回押しても 1 つ
  await api("PUT /api/chats/:chatId/image-hosts", { params: { chatId: chatId }, body: { host: "example.com" } });
  assert.equal((await api("GET /api/chats/:chatId/image-hosts", { params: { chatId: chatId } })).body.hosts.length, 1);
  const changed = events.filter((e) => e.type === "chat_image_hosts");
  assert.equal(changed.length, 2);
  assert.equal(changed[0].type === "chat_image_hosts" && changed[0].chat_id, chatId);

  const revoked = await api("DELETE /api/chats/:chatId/image-hosts", { params: { chatId: chatId }, query: { host: "example.com" } });
  assert.deepEqual(revoked.body, { hosts: [] });
  // 使えないホストの名前・ないチャット
  assert.equal((await api("PUT /api/chats/:chatId/image-hosts", { params: { chatId: chatId }, body: { host: "a b" } })).status, 400);
  assert.equal((await api("GET /api/chats/:chatId/image-hosts", { params: { chatId: 999 } })).status, 404);
});

test("許可したホストの画像だけを返し、2 回目からは覚えた画像を返す（取り消すと覚えも消える）", async () => {
  const ctx = setup({ features: ["remoteImages"] });
  const { app, api, imageFake } = ctx;
  const chatId = await doneChat(ctx);
  const url = "https://images.example.com/a.png";
  imageFake.images[url] = { contentType: "image/png", body: PNG };

  // 許可していなければ取りに行かない
  const denied = await app.request(imageUrl(chatId, url), { headers: AUTH });
  assert.equal(denied.status, 400);
  assert.match((await denied.json()).error, /images\.example\.com の画像の表示を許可していません/);
  assert.deepEqual(imageFake.fetched, []);

  await api("PUT /api/chats/:chatId/image-hosts", { params: { chatId: chatId }, body: { host: "images.example.com" } });
  const first = await app.request(imageUrl(chatId, url), { headers: AUTH });
  assert.equal(first.status, 200);
  assert.equal(first.headers.get("content-type"), "image/png");
  assert.equal(first.headers.get("content-security-policy"), "sandbox");
  assert.equal(first.headers.get("x-content-type-options"), "nosniff");
  assert.deepEqual(Buffer.from(await first.arrayBuffer()), PNG);
  const second = await app.request(imageUrl(chatId, url), { headers: AUTH });
  assert.deepEqual(Buffer.from(await second.arrayBuffer()), PNG);
  assert.deepEqual(imageFake.fetched, [url]);

  // http(s) でないもの・読めないものは断る
  assert.equal((await app.request(imageUrl(chatId, "data:image/png;base64,AAAA"), { headers: AUTH })).status, 400);
  // 相手が 404 なら 400 と理由
  const missing = await app.request(imageUrl(chatId, "https://images.example.com/none.png"), { headers: AUTH });
  assert.equal(missing.status, 400);

  // 取り消すと許可も覚えも消え、もう返さない
  await api("DELETE /api/chats/:chatId/image-hosts", { params: { chatId: chatId }, query: { host: "images.example.com" } });
  assert.equal(ctx.store.chatImages.cached(chatId, "x"), undefined);
  assert.equal(ctx.store.chatImages.totalSize(), 0);
  assert.equal((await app.request(imageUrl(chatId, url), { headers: AUTH })).status, 400);
});

test("分岐すると、表示の許可と覚えた画像を新しいチャットに写す（取りに行き直さない）", async () => {
  const ctx = setup({ features: ["remoteImages"] });
  const { app, api, imageFake } = ctx;
  const chatId = await doneChat(ctx);
  const url = "https://images.example.com/b.png";
  imageFake.images[url] = { contentType: "image/png", body: PNG };
  await api("PUT /api/chats/:chatId/image-hosts", { params: { chatId: chatId }, body: { host: "images.example.com" } });
  await app.request(imageUrl(chatId, url), { headers: AUTH });

  const result = (await eventsOf(ctx, chatId)).find((e) => e.type === "result")!;
  const forked = await api("POST /api/chats/:chatId/fork", { params: { chatId: chatId }, body: { event_id: result.id } });
  assert.equal(forked.status, 201);
  assert.deepEqual((await api("GET /api/chats/:chatId/image-hosts", { params: { chatId: forked.body.id } })).body.hosts.map((h: { host: string }) => h.host), ["images.example.com"]);
  const copied = await app.request(imageUrl(forked.body.id, url), { headers: AUTH });
  assert.deepEqual(Buffer.from(await copied.arrayBuffer()), PNG);
  assert.deepEqual(imageFake.fetched, [url]);
});

test("チャットを本当に消すと、表示の許可と覚えた画像のフォルダも消える", async () => {
  const ctx = setup({ features: ["remoteImages"] });
  const { app, api, store, imageFake, trashBin, trashClock, k } = ctx;
  const chatId = await doneChat(ctx);
  const url = "https://images.example.com/c.png";
  imageFake.images[url] = { contentType: "image/png", body: PNG };
  await api("PUT /api/chats/:chatId/image-hosts", { params: { chatId: chatId }, body: { host: "images.example.com" } });
  await app.request(imageUrl(chatId, url), { headers: AUTH });
  const folder = path.join(remoteImageCacheDir(k.paths.dataDir), String(chatId));
  assert.equal(fs.existsSync(folder), true);

  assert.equal((await api("DELETE /api/chats/:chatId", { params: { chatId: chatId } })).status, 200);
  trashClock.now += 4 * 24 * 60 * 60 * 1000;
  await trashBin.sweep();
  assert.equal(fs.existsSync(folder), false);
  assert.deepEqual(store.chatImages.hosts(chatId), []);
});

test("手元の画像（返答の `![](docs/a.png)`）は、相対パスならチャットの作業場所から読む（作業場所の外は断る）", async () => {
  const ctx = setup({ features: ["remoteImages"] });
  const { app, project } = ctx;
  const chatId = await doneChat(ctx);
  fs.mkdirSync(path.join(project.repo_path, "docs"), { recursive: true });
  fs.writeFileSync(path.join(project.repo_path, "docs", "a.png"), PNG);
  const res = await app.request(`/api/chats/${chatId}/tool-image?path=${encodeURIComponent("docs/a.png")}`, { headers: AUTH });
  assert.equal(res.status, 200);
  assert.deepEqual(Buffer.from(await res.arrayBuffer()), PNG);
  const outside = await app.request(`/api/chats/${chatId}/tool-image?path=${encodeURIComponent("../../outside.png")}`, { headers: AUTH });
  assert.equal(outside.status, 400);
});

test("作業場所を移したチャットでは、区切りより前の記録（at）の画像は、そのときの作業場所から読む（メモの仕様書「0025」の H5）", async () => {
  const ctx = setup({ features: ["remoteImages"] });
  const { app, project, store } = ctx;
  const chatId = await doneChat(ctx);
  const before = (await eventsOf(ctx, chatId)).at(-1)!.id;
  // 移す前の作業場所（もう店のチャットからは引けない場所）に画像を置き、区切りを残す
  const old = tempDir();
  fs.mkdirSync(path.join(old, "docs"), { recursive: true });
  fs.writeFileSync(path.join(old, "docs", "b.png"), PNG);
  const place = { project_id: project.id, branch: "feat/old" };
  store.events.add(chatId, {
    type: "workplace_moved",
    from: { ...place, worktree_path: old, dir: old },
    to: { ...place, worktree_path: null, branch: "main", dir: project.repo_path },
    reason: "user",
  });
  const get = (p: string, at?: number) =>
    app.request(`/api/chats/${chatId}/tool-image?path=${encodeURIComponent(p)}${at === undefined ? "" : `&at=${at}`}`, { headers: AUTH });
  // 区切りより前の記録なら、相対パスは移す前の作業場所から
  const res = await get("docs/b.png", before);
  assert.equal(res.status, 200);
  assert.deepEqual(Buffer.from(await res.arrayBuffer()), PNG);
  // 区切りより後ろ（at なし）は、いまの作業場所から読むのでない
  assert.equal((await get("docs/b.png")).status, 404);
  // 移す前の作業場所の絶対パスも読める場所に入る（読んだ画像の呼び出しは絶対パス）
  assert.equal((await get(path.join(old, "docs", "b.png"))).status, 200);
});

test("使用容量の画面から消すと、覚えた画像のファイルと行が全部消え、許可は残って、次に出すときに取り直す", async () => {
  const ctx = setup({ features: ["remoteImages"] });
  const { app, api, imageFake, k } = ctx;
  const chatId = await doneChat(ctx);
  const url = "https://images.example.com/a.png";
  imageFake.images[url] = { contentType: "image/png", body: Buffer.concat([PNG, Buffer.alloc(100_000, 1)]) };
  await api("PUT /api/chats/:chatId/image-hosts", { params: { chatId }, body: { host: "images.example.com" } });
  const show = () => app.request(imageUrl(chatId, url), { headers: AUTH });
  await show();
  await measureStorage(ctx, "caches");
  assert.match((await checkStorage(ctx, "remoteImages.images", ["images"])).notes[0]!.text, /元のページから消えた画像は、見られなくなります/);
  assert.equal(await removeFromStorage(ctx, "remoteImages.images", "purge", ["images"]), null);
  assert.equal(fs.existsSync(remoteImageCacheDir(k.paths.dataDir)), false);
  assert.deepEqual({ ...k.db.prepare("SELECT count(*) AS n FROM chat_image_cache").get() }, { n: 0 });
  assert.equal((await show()).status, 200);
  assert.equal(imageFake.fetched.length, 2);
});
