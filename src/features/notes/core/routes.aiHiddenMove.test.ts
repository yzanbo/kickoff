// API のテスト: 同じプロジェクトの中で、ふつうのノート ⇔ AI に見せないノートへ動かす（POST …/notes/move の to_area）。
// 入れるときはノートのチャットの扱いを選ばせ（一緒にゴミ箱へ / ふつうのチャットとして残す）、作業中なら断る。出すときはそのまま動かす。ほかのプロジェクトへは断る
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import type { BusEvent } from "@shared/foundation/contract";
import { NOTE_CHATS_CHOICE_REQUIRED } from "@shared/notes/areas";
import type { NoteMoveBody } from "@shared/notes/api";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { setup } from "@/app/core/testing/testServer";
import { until } from "@/app/core/testing/testCore";
import { chatOf } from "@/features/chat/core/testing";

const FEATURES = ["notes", "settings", "trash", "database", "workplaceMove"] as const;

function setupMove() {
  const ctx = setup({ features: FEATURES });
  const params = { projectId: ctx.project.id };
  const events: BusEvent[] = [];
  ctx.bus.subscribe((e) => events.push(e));
  const create = (file: string, area: "notes" | "ai_hidden" = "notes") => ctx.api("POST /api/projects/:projectId/notes", { params, body: { path: file, content: file, ...(area === "ai_hidden" ? { area } : {}) } });
  const move = (body: NoteMoveBody) => ctx.call("POST", `/api/projects/${ctx.project.id}/notes/move`, body);
  const list = async (area: "notes" | "ai_hidden") => (await ctx.api("GET /api/projects/:projectId/notes", { params, query: area === "ai_hidden" ? { area } : {} })).body;
  /** ノートのチャットを始めて、終わるまで待つ */
  const noteChat = async (file: string) => {
    const chat = (await ctx.api("POST /api/projects/:projectId/note/chat", { params, body: { path: file, text: "整えて" } })).body;
    await until(async () => (await chatOf(ctx, chat.id)).status === "completed");
    return chat.id as number;
  };
  return { ...ctx, params, events, create, move, list, noteChat };
}

test("入れる・出す: ノートのチャットのないノートは、そのまま AI に見せないノートへ入れ、ふつうのノートへ出せる（知らせに行き先の置き場）", async () => {
  const { create, move, list, events } = setupMove();
  await create("設計/鍵.md");
  events.length = 0;
  const hidden = await move({ from: "設計", to: "控え/設計", to_area: "ai_hidden" });
  assert.deepEqual([hidden.status, hidden.body], [200, { path: "控え/設計" }]);
  const hiddenList = await list("ai_hidden");
  assert.ok(fs.existsSync(path.join(hiddenList.dir, "控え", "設計", "鍵.md")));
  assert.ok(!fs.existsSync(path.join((await list("notes")).dir, "設計")));
  // 元の置き場の知らせに行き先の置き場が付き、行き先の置き場にも知らせる
  assert.ok(events.some((e) => e.type === "notes" && e.area === undefined && e.moved?.to_area === "ai_hidden" && e.moved.to === "控え/設計"));
  assert.ok(events.some((e) => e.type === "notes" && e.area === "ai_hidden" && e.path === "控え/設計"));

  const shown = await move({ from: "控え/設計/鍵.md", to: "鍵.md", area: "ai_hidden", to_area: "notes" });
  assert.equal(shown.status, 200);
  assert.ok(fs.existsSync(path.join((await list("notes")).dir, "鍵.md")));
  // 同じ名前は上書きしない
  await create("鍵.md", "ai_hidden");
  assert.equal((await move({ from: "鍵.md", to: "鍵.md", to_area: "ai_hidden" })).status, 409);
});

test("入れる: ノートのチャットがあれば扱いを選ばせ（選ぶまでは動かさない）、残すならノートとのつながりを外したふつうのチャットにする", async () => {
  const { create, move, list, noteChat, store } = setupMove();
  await create("案.md");
  const chatId = await noteChat("案.md");
  const refused = await move({ from: "案.md", to: "案.md", to_area: "ai_hidden" });
  assert.equal(refused.status, 409);
  assert.equal(refused.body.code, NOTE_CHATS_CHOICE_REQUIRED);
  assert.ok(fs.existsSync(path.join((await list("notes")).dir, "案.md")));

  assert.equal((await move({ from: "案.md", to: "案.md", to_area: "ai_hidden", note_chats: "keep" })).status, 200);
  const kept = store.chats.get(chatId);
  assert.equal(kept?.note_path, null);
  assert.equal(kept?.archived_at, null);
  assert.ok(fs.existsSync(path.join((await list("ai_hidden")).dir, "案.md")));
});

test("入れる: 一緒にゴミ箱へなら、ノートのチャット（フォルダの中のノートのものも）をつながりを外してゴミ箱へ入れ、戻すとふつうのチャット", async () => {
  const { api, params, create, move, noteChat, store } = setupMove();
  await create("設計/画面.md");
  const chatId = await noteChat("設計/画面.md");
  assert.equal((await move({ from: "設計", to: "設計", to_area: "ai_hidden", note_chats: "trash" })).status, 200);
  assert.equal(store.chats.get(chatId), undefined);
  const item = (await api("GET /api/projects/:projectId/trash", { params })).body.find((i) => i.kind === "chat" && i.chat_id === chatId);
  assert.ok(item);
  await api("POST /api/trash/:itemId/restore", { params: { itemId: item.id }, body: {} });
  assert.equal(store.chats.get(chatId)?.note_path, null);
});

test("入れる: ノートのチャットが作業中なら断り、ファイルもチャットも動かさない。AI に見せないノートはほかのプロジェクトへ動かさない", async () => {
  const ctx = setupMove();
  const { create, move, list, noteChat, provider, runner, store } = ctx;
  await create("案.md");
  const chatId = await noteChat("案.md");
  const release = provider.hold();
  await ctx.api("POST /api/chats/:chatId/messages", { params: { chatId }, body: { text: "もう一度" } });
  await until(() => runner.isBusy(chatId));
  const busy = await move({ from: "案.md", to: "案.md", to_area: "ai_hidden", note_chats: "trash" });
  assert.equal(busy.status, 409);
  assert.match(busy.body.error, /作業中なので/);
  release();
  await until(() => !runner.isBusy(chatId));
  assert.ok(fs.existsSync(path.join((await list("notes")).dir, "案.md")));
  assert.equal(store.chats.get(chatId)?.note_path, "案.md");

  const other = store.projects.create({ name: "ほか", repo_path: tempDir(), provider: "claude" });
  assert.equal((await move({ from: "案.md", to: "案.md", to_project_id: other.id, to_area: "ai_hidden" })).status, 400);
  await create("秘密.md", "ai_hidden");
  assert.equal((await move({ from: "秘密.md", to: "秘密.md", area: "ai_hidden", to_project_id: other.id, to_area: "notes" })).status, 400);
});
