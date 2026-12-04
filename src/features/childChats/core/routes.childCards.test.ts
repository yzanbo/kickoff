// API のテスト: 子チャットのカード用の要約（親の流れの中のカード。読むルート・変わったときの SSE・ゴミ箱の子）
import assert from "node:assert/strict";
import { test } from "vitest";
import type { ChildCard } from "@shared/childChats/cards";
import { setup, until } from "@/app/core/testing/testServer";
import { chatOf, eventsOf, sendAndWait, untilIdle } from "@/features/chat/core/testing";

type Ctx = ReturnType<typeof setup>;

/** 最後の返答が「原因は A でした。」の、終わった子チャット */
async function childWithReply(ctx: Ctx, parentId: number) {
  ctx.provider.emits = [
    { type: "text", text: "確認します" },
    { type: "tool_use", id: "r1", name: "Read", input: { file_path: "a.ts" } },
    { type: "tool_result", tool_use_id: "r1", content: "…", is_error: false },
    { type: "text", text: "原因は A でした。" },
  ];
  const child = await chatOf(ctx, await sendAndWait(ctx, { projectId: ctx.project.id, text: "調べて", parentChatId: parentId }));
  ctx.provider.emits = [];
  const end = (await eventsOf(ctx, child.id)).find((e) => e.type === "result")!;
  return { child, end };
}

test("子チャットのカード: 直接の子チャットの要約（最後の返答の書き出し・渡した記録・最後に動いた時刻）を読める。孫は入れない", async () => {
  const ctx = setup({ features: ["childChats", "settings", "workplaceMove"] });
  const { api } = ctx;
  const parentId = await sendAndWait(ctx, { projectId: ctx.project.id, text: "親" });
  const { child, end } = await childWithReply(ctx, parentId);
  await sendAndWait(ctx, { projectId: ctx.project.id, text: "孫", parentChatId: child.id });

  const before = (await api("GET /api/chats/:chatId/child-cards", { params: { chatId: parentId } })).body;
  assert.deepEqual(before.trashed, []);
  assert.deepEqual(before.cards.map((c) => c.chat_id), [child.id]);
  const [card] = before.cards;
  assert.equal(card.parent_chat_id, parentId);
  assert.deepEqual(card.reply, { turn_event_id: end.id, excerpt: "原因は A でした。" });
  assert.equal(card.activity, null);
  assert.equal(card.handed, null);
  assert.equal(card.failure, null);
  assert.equal(card.last_activity_at, (await eventsOf(ctx, child.id)).at(-1)!.created_at);

  // 親に渡すと、渡した記録が要約に入る
  await api("POST /api/chats/:chatId/handoff", { params: { chatId: child.id }, body: { via: "composer", turn_event_id: end.id } });
  const after = (await api("GET /api/chats/:chatId/child-cards", { params: { chatId: parentId } })).body.cards[0];
  assert.equal(after.handed?.turn_event_id, end.id);
  assert.equal(after.handed?.via, "composer");
  // 入力欄に入れただけでは、親の発言はまだない。送ると、その発言の ID が入る
  assert.equal(after.handed?.parent_event_id, null);
  await api("POST /api/chats/:chatId/handoff", { params: { chatId: child.id }, body: { via: "send", turn_event_id: end.id } });
  await untilIdle(ctx, parentId);
  const said = (await eventsOf(ctx, parentId)).findLast((e) => e.type === "user")!;
  const sent = (await api("GET /api/chats/:chatId/child-cards", { params: { chatId: parentId } })).body.cards[0];
  assert.equal(sent.handed?.parent_event_id, said.id);
});

test("子チャットのカード: 子チャットの記録・状態が変わると、まとめてから SSE の child_card で要約を配る（同じ中身は配り直さない）", async () => {
  const ctx = setup({ features: ["childChats", "settings", "workplaceMove"] });
  const { api, bus } = ctx;
  const parentId = await sendAndWait(ctx, { projectId: ctx.project.id, text: "親" });
  const cards: ChildCard[] = [];
  bus.subscribe((e) => e.type === "child_card" && cards.push(e.card));
  const { child, end } = await childWithReply(ctx, parentId);
  await until(() => cards.at(-1)?.reply?.turn_event_id === end.id);
  assert.ok(cards.every((c) => c.chat_id === child.id && c.parent_chat_id === parentId), "親のないチャットの知らせでは配らない");

  // 作業中は、いちばん新しいツールの呼び出しを「いまの動き」として配る
  ctx.provider.emits = [{ type: "tool_use", id: "g1", name: "Grep", input: { pattern: "session" } }];
  const release = ctx.provider.hold();
  await api("POST /api/chats/:chatId/messages", { params: { chatId: child.id }, body: { text: "続き" } });
  await until(() => cards.at(-1)?.activity?.name === "Grep");
  assert.deepEqual(cards.at(-1)!.activity, { name: "Grep", input: { pattern: "session" } });
  release();
  await untilIdle(ctx, child.id);
  await until(() => cards.at(-1)?.activity === null);
  // 記録が変わらない知らせ（名前の変更）では、同じ要約を配り直さない
  const count = cards.length;
  await api("PATCH /api/chats/:chatId", { params: { chatId: child.id }, body: { title: "名前を変えた" } });
  await until(async () => (await chatOf(ctx, child.id)).title === "名前を変えた");
  assert.equal((await api("GET /api/chats/:chatId/child-cards", { params: { chatId: parentId } })).body.cards.length, 1);
  assert.equal(cards.length, count);
});

test("子チャットのカード: ゴミ箱に入れた子チャットは、戻すためのゴミ箱の行と聞いた記録を添えて trashed に入る。戻すと cards に戻る", async () => {
  const ctx = setup({ features: ["childChats", "settings", "workplaceMove", "trash"] });
  const { api } = ctx;
  const parentId = await sendAndWait(ctx, { projectId: ctx.project.id, text: "親" });
  const { child } = await childWithReply(ctx, parentId);
  const removed = await api("DELETE /api/chats/:chatId", { params: { chatId: child.id } });
  const listed = (await api("GET /api/chats/:chatId/child-cards", { params: { chatId: parentId } })).body;
  assert.deepEqual(listed.cards, []);
  assert.deepEqual(listed.trashed, [{ chat_id: child.id, title: child.title, parent_event_id: child.parent_event_id, trash_id: removed.body.trash_id }]);

  await api("POST /api/trash/:itemId/restore", { params: { itemId: removed.body.trash_id }, body: {} });
  const restored = (await api("GET /api/chats/:chatId/child-cards", { params: { chatId: parentId } })).body;
  assert.deepEqual(restored.trashed, []);
  assert.deepEqual(restored.cards.map((c) => c.chat_id), [child.id]);
});
