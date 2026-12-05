// API のテスト: 送るルート 1 本（POST /messages の when）と送信待ちのルート（POST /queue の commands・POST /queue/send・PUT /queue/editing の lane）（共通の準備は testing/testServer.ts）
import assert from "node:assert/strict";
import { test } from "vitest";
import { setup, until } from "@/app/core/testing/testServer";

const texts = (body: { messages: { text: string }[] }) => body.messages.map((m) => m.text);

/** 作業中のチャット（偽のプロバイダーは release まで終わらない） */
async function busyChat() {
  const ctx = setup({ features: ["chat"] });
  const release = ctx.provider.hold();
  const chatId = (await ctx.api("POST /api/projects/:projectId/chats", { params: { projectId: ctx.project.id }, body: { text: "1" } })).body.id as number;
  await until(() => ctx.provider.prompts.length === 1);
  return { ...ctx, chatId, release };
}

test("送るルート: when を省けば作業中は 409（前からのルート・答えはチャット）。now は止めずに伝え、later は送信待ちに入れる（答えは結果・チャット・送信待ち）", async () => {
  const { call, api, chatId, provider, runner, release } = await busyChat();
  assert.equal((await api("POST /api/chats/:chatId/messages", { params: { chatId: chatId }, body: { text: "x" } })).status, 409);
  const told = (await call("POST", `/api/chats/${chatId}/messages`, { text: "いま", when: "now" })).body;
  assert.deepEqual([told.result, told.chat.id, told.chat.status, told.queue.messages], ["told", chatId, "running", []]);
  assert.deepEqual(provider.told, ["いま"]);
  const queued = (await call("POST", `/api/chats/${chatId}/messages`, { text: "次", when: "later" })).body;
  assert.deepEqual([queued.result, texts(queued.queue)], ["queued", ["次"]]);
  release();
  await until(() => provider.prompts.length === 2 && !runner.isBusy(chatId));
  // 作業していなければ、when があってもすぐ送る（前からのルートは答えがチャット）
  const sent = (await call("POST", `/api/chats/${chatId}/messages`, { text: "続き", when: "later" })).body;
  assert.deepEqual([sent.result, sent.chat.status], ["sent", "running"]);
  await until(() => !runner.isBusy(chatId));
  assert.equal((await call("POST", `/api/chats/${chatId}/messages`, { text: "さらに" })).body.id, chatId);
  await until(() => !runner.isBusy(chatId));
});

test("送信待ちの命令の列: 全部通るか、1 つも変えない（答えはそのあとの送信待ち）", async () => {
  const { api, chatId, release } = await busyChat();
  for (const text of ["a", "b", "c"]) await api("POST /api/chats/:chatId/messages", { params: { chatId: chatId }, body: { text, when: "later" } });
  const ids = ((await api("GET /api/chats/:chatId", { params: { chatId: chatId } })).body.live.queue.messages as { id: string }[]).map((m) => m.id);
  const moved = (await api("POST /api/chats/:chatId/queue", { params: { chatId: chatId }, body: { commands: [{ op: "move", ids: [ids[2]], to: "top" }, { op: "stop_after", id: ids[2], stop: true }] } })).body;
  assert.deepEqual([texts(moved), moved.stops], [["c", "a", "b"], [1]]);
  // 1 つでも断られたら、前の命令も当てない
  const rejected = await api("POST /api/chats/:chatId/queue", { params: { chatId: chatId }, body: { commands: [{ op: "set_paused", paused: true }, { op: "remove", ids: ["nope"] }] } });
  assert.equal(rejected.status, 404);
  const live = (await api("GET /api/chats/:chatId", { params: { chatId: chatId } })).body.live.queue;
  assert.deepEqual([texts(live), live.paused], [["c", "a", "b"], false]);
  assert.equal((await api("POST /api/chats/:chatId/queue", { params: { chatId: chatId }, body: { commands: [] } })).status, 400);
  const removed = (await api("POST /api/chats/:chatId/queue", { params: { chatId: chatId }, body: { commands: [{ op: "remove", ids: [ids[0]] }, { op: "add_action", action: "compact", after: null }] } })).body;
  assert.deepEqual(texts(removed), ["c", "b", ""]);
  await api("POST /api/chats/:chatId/queue", { params: { chatId: chatId }, body: { commands: [{ op: "clear" }] } });
  release();
});

test("送信待ちをすぐ送るルート: now はその 1 件を伝え、all はまとめて 1 件に、in_order は止めていても順に送る。書き直しは lane で預かりも", async () => {
  const { call, api, chatId, provider, runner, release } = await busyChat();
  for (const text of ["a", "b", "c"]) await api("POST /api/chats/:chatId/messages", { params: { chatId: chatId }, body: { text, when: "later" } });
  const ids = ((await api("GET /api/chats/:chatId", { params: { chatId: chatId } })).body.live.queue.messages as { id: string }[]).map((m) => m.id);
  assert.deepEqual(texts((await api("POST /api/chats/:chatId/queue/send", { params: { chatId: chatId }, body: { mode: "now", ids: [ids[0]] } })).body), ["b", "c"]);
  assert.deepEqual(provider.told, ["a"]);
  assert.equal((await api("POST /api/chats/:chatId/queue/send", { params: { chatId: chatId }, body: { mode: "now", ids: ["nope"] } })).status, 404);
  assert.equal((await call("POST", `/api/chats/${chatId}/queue/send`, { mode: "later" })).status, 400);
  // 書き直している行（lane を省けば送信待ち）
  assert.equal((await api("PUT /api/chats/:chatId/queue/editing", { params: { chatId: chatId }, body: { ids: [ids[1]] } })).body.messages.length, 2);
  assert.equal((await api("PUT /api/chats/:chatId/queue/editing", { params: { chatId: chatId }, body: { lane: "now", ids: [] } })).status, 200);
  await api("PUT /api/chats/:chatId/queue/editing", { params: { chatId: chatId }, body: { ids: [] } });
  assert.deepEqual(texts((await api("POST /api/chats/:chatId/queue/send", { params: { chatId: chatId }, body: { mode: "all" } })).body), []);
  assert.equal(provider.told.length, 2);
  await api("POST /api/chats/:chatId/messages", { params: { chatId: chatId }, body: { text: "d", when: "later" } });
  await api("POST /api/chats/:chatId/queue", { params: { chatId: chatId }, body: { commands: [{ op: "set_paused", paused: true }] } });
  release();
  await until(() => !runner.isBusy(chatId));
  await api("POST /api/chats/:chatId/queue/send", { params: { chatId: chatId }, body: { mode: "in_order" } });
  await until(() => provider.prompts.at(-1) === "d");
  await until(() => !runner.isBusy(chatId));
});

test("送信中: 送信待ちから取り出した指示は、発言を記録するまで sending に出し、発言の知らせのあとに外す", async () => {
  const { api, project, runner, provider, bus } = setup({ features: ["chat"] });
  const seen: string[] = [];
  bus.subscribe((e) => {
    if (e.type === "chat_live") seen.push(`live:${e.live.queue.sending.map((m) => m.text).join()}`);
    if (e.type === "chat_event" && e.event.type === "user") seen.push(`user:${e.event.data.text}`);
  });
  const release = provider.hold();
  const chatId = (await api("POST /api/projects/:projectId/chats", { params: { projectId: project.id }, body: { text: "1" } })).body.id;
  await until(() => provider.prompts.length === 1);
  await api("POST /api/chats/:chatId/messages", { params: { chatId: chatId }, body: { text: "次", when: "later" } });
  release();
  await until(() => provider.prompts.length === 2 && !runner.isBusy(chatId));
  const sending = seen.indexOf("live:次");
  assert.ok(sending >= 0, "送信中が配られる");
  assert.deepEqual(seen.slice(sending, sending + 3), ["live:次", "user:次", "live:"]);
  assert.deepEqual(runner.live(chatId).queue.sending, []);
});
