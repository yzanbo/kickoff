// API のテスト: ファイルの控え（作業の始めと終わり・開いたときの前もっての控え。共通の準備は testing/testServer.ts）
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import { setup, until } from "@/app/core/testing/testServer";

test("ファイルの控え: どの AI の作業も始めと終わりに控え、開いたプロジェクト・チャットの作業場所は前もって控える（切っていれば取らない）", async () => {
  const { api, project, runner, provider, fileSnapshots, store, k } = setup({ features: ["chat"], chat: { fileSnapshots: true } });
  const root = path.join(k.paths.dataDir, "file-snapshots");
  fs.writeFileSync(path.join(project.repo_path, "a.txt"), "a0");
  await api("GET /api/projects/:projectId/chats", { params: { projectId: project.id } });
  await fileSnapshots!.idle();
  assert.equal(fs.readdirSync(root).length, 1);

  const release = provider.hold();
  const chatId: number = (await api("POST /api/projects/:projectId/chats", { params: { projectId: project.id }, body: { text: "1", provider: "codex" } })).body.id;
  // AI が動き出したら（始めの控えは頼んである）、控え終わるのを待つ
  await until(() => provider.prompts.length === 1);
  await fileSnapshots!.idle();
  // AI が作業の途中で変える
  fs.writeFileSync(path.join(project.repo_path, "a.txt"), "a1");
  release();
  await until(() => !runner.isBusy(chatId));
  await api("GET /api/chats/:chatId", { params: { chatId } });
  const user = store.events.list(chatId).find((e) => e.type === "user")!;
  const plan = await fileSnapshots!.preview(chatId, { id: user.id, message_uuid: user.type === "user" ? user.data.message_uuid : undefined }, project.repo_path);
  assert.deepEqual(plan.files.map((f) => [f.name, f.change]), [["a.txt", "modified"]]);

  const off = setup({ features: ["chat"] });
  assert.equal(off.fileSnapshots, null);
});

/** 控えを取る準備と、AI の作業の途中でファイルを変える関数（始めの控えを取り終えてから変え、終わりの控えまで待つ） */
function withSnapshots() {
  const ctx = setup({ features: ["chat", "childChats"], chat: { fileSnapshots: true } });
  const dir = ctx.project.repo_path;
  const write = (name: string, text: string) => fs.writeFileSync(path.join(dir, name), text);
  const read = (name: string) => fs.readFileSync(path.join(dir, name), "utf8");
  const turn = async (send: () => Promise<number>, change: () => void): Promise<number> => {
    const release = ctx.provider.hold();
    const count = ctx.provider.prompts.length;
    const chatId = await send();
    await until(() => ctx.provider.prompts.length === count + 1);
    await ctx.fileSnapshots!.idle();
    change();
    release();
    await until(() => !ctx.runner.isBusy(chatId));
    await ctx.fileSnapshots!.idle();
    return chatId;
  };
  const users = (chatId: number) => ctx.store.events.list(chatId).filter((e) => e.type === "user");
  return { ...ctx, dir, write, read, turn, users };
}

test("ファイルを戻す API: どの AI でも、区切りより前の発言へも控えから戻す。dry_run は一覧だけ、ほかから変わったファイルは選んだものだけ。控えがない・作業中は断る", async () => {
  const { api, project, store, runner, provider, dir, write, read, turn, users } = withSnapshots();
  write("a.txt", "a0");
  const create = async () => (await api("POST /api/projects/:projectId/chats", { params: { projectId: project.id }, body: { text: "1", provider: "codex" } })).body.id;
  const chatId = await turn(create, () => (write("a.txt", "a1"), write("n.txt", "new")));
  // AI を切り替えた区切りのあとに、利用者が a.txt を直した
  store.events.add(chatId, { type: "provider_switched", from: "codex", to: "claude" });
  write("a.txt", "a-user");
  const [user] = users(chatId);

  const count = store.events.list(chatId).length;
  const dry = await api("POST /api/chats/:chatId/rewind-files", { params: { chatId }, body: { event_id: user.id, dry_run: true } });
  assert.deepEqual(dry.body.files.map((f) => [f.name, f.change]), [["n.txt", "added"]]);
  assert.deepEqual(dry.body.changed_elsewhere.map((f) => [f.name, f.change]), [["a.txt", "modified"]]);
  assert.equal(store.events.list(chatId).length, count);

  // ほかから変わった a.txt も選んで戻す: お知らせを残し、会話の記録は消さない
  const done = await api("POST /api/chats/:chatId/rewind-files", { params: { chatId }, body: { event_id: user.id, restore_changed_elsewhere: [path.join(dir, "a.txt")] } });
  assert.equal(done.status, 200);
  assert.equal(read("a.txt"), "a0");
  assert.equal(fs.existsSync(path.join(dir, "n.txt")), false);
  assert.equal(store.events.list(chatId).length, count + 1);
  assert.match(JSON.stringify(store.events.list(chatId).at(-1)!.data), /2 個のファイル/);

  // 控えのない発言・作業中
  const early = store.events.add(chatId, { type: "user", text: "控えの前", message_uuid: "early" });
  assert.equal((await api("POST /api/chats/:chatId/rewind-files", { params: { chatId }, body: { event_id: early.id, dry_run: true } })).status, 400);
  const release = provider.hold();
  await api("POST /api/chats/:chatId/messages", { params: { chatId }, body: { text: "2" } });
  await until(() => runner.isBusy(chatId));
  assert.equal((await api("POST /api/chats/:chatId/rewind-files", { params: { chatId }, body: { event_id: user.id } })).status, 409);
  release();
  await until(() => !runner.isBusy(chatId));
});

test("巻き戻しの API: restore_files なら、送り直す前にファイルも控えから戻す。戻せなければ何も消さずに 400", async () => {
  const { api, project, store, runner, provider, write, read, turn, users } = withSnapshots();
  write("a.txt", "a0");
  const create = async () => (await api("POST /api/projects/:projectId/chats", { params: { projectId: project.id }, body: { text: "1" } })).body.id;
  const chatId = await turn(create, () => write("a.txt", "a1"));
  await turn(async () => (await api("POST /api/chats/:chatId/messages", { params: { chatId }, body: { text: "2" } }), chatId), () => write("a.txt", "a2"));
  const second = users(chatId)[1];
  assert.equal((await api("POST /api/chats/:chatId/rewind", { params: { chatId }, body: { event_id: second.id, text: "2'", restore_files: true } })).status, 200);
  assert.equal(read("a.txt"), "a1");
  await until(() => !runner.isBusy(chatId) && provider.prompts.length === 3);
  assert.ok(store.events.list(chatId).some((e) => e.type === "notice" && /ファイルもこの発言を送る前の状態に戻しました: 1 個のファイル: a\.txt/.test(JSON.stringify(e.data))));

  const early = store.events.add(chatId, { type: "user", text: "控えの前", message_uuid: "early" });
  const count = store.events.list(chatId).length;
  const refused = await api("POST /api/chats/:chatId/rewind", { params: { chatId }, body: { event_id: early.id, text: "x", restore_files: true } });
  assert.equal(refused.status, 400);
  assert.equal(store.events.list(chatId).length, count);
});
