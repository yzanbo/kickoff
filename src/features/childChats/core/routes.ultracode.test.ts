// API のテスト: ultracode とワークフローの規模（作る・送るときの保存、分岐・子チャットへの引き継ぎ）
import assert from "node:assert/strict";
import { test } from "vitest";
import type { Chat } from "@shared/chat/types";
import { setup, until } from "@/app/core/testing/testServer";
import { setupCore } from "@/app/core/testing/testCore";
import { ScriptedProvider } from "@/features/ai/core/testing";
import { eventsOf, sendAndWait } from "@/features/chat/core/testing";

const picked = ({ ultracode, workflow_size }: Pick<Chat, "ultracode" | "workflow_size">) => [ultracode, workflow_size];

test("作るとき・送るときに選んだ値をチャットに残し、書いていない項目は変えない。知らない規模は 400、使えない AI ではオフ", async () => {
  const { call, project, store, runner } = setup({ features: ["chat"] });
  const create = (body: object) => call("POST", `/api/projects/${project.id}/chats`, { text: "x", ...body });
  assert.deepEqual(picked((await create({})).body), [false, null]);
  const made = await create({ options: { ultracode: true, workflow_size: "large" } });
  assert.deepEqual(picked(made.body), [true, "large"]);
  assert.equal((await create({ options: { workflow_size: "huge" } })).status, 400);
  assert.deepEqual(picked((await create({ provider: "cursor", options: { ultracode: true, workflow_size: "large" } })).body), [false, null]);

  const id: number = made.body.id;
  const send = async (options: object) => {
    await until(() => !runner.isBusy(id));
    assert.equal((await call("POST", `/api/chats/${id}/messages`, { text: "続き", options })).status, 200);
    await until(() => !runner.isBusy(id));
    return picked(store.chats.get(id)!);
  };
  assert.deepEqual(await send({ effort: "low" }), [true, "large"]);
  assert.deepEqual(await send({ workflow_size: null }), [true, null]);
  assert.deepEqual(await send({ ultracode: false, workflow_size: "small" }), [false, "small"]);
  await until(() => store.chats.list().every((c) => !runner.isBusy(c.id)));
});

test("分岐したチャットは元の値を写し、子チャットは会話を引き継いでもオフから始まる", async () => {
  const ctx = setup({ features: ["childChats"] });
  const { api, store, project } = ctx;
  const chatId = await sendAndWait(ctx, { projectId: project.id, text: "1" });
  store.chats.update(chatId, { ultracode: true, workflow_size: "small" });
  const result = (await eventsOf(ctx, chatId)).find((e) => e.type === "result")!;
  assert.deepEqual(picked((await api("POST /api/chats/:chatId/fork", { params: { chatId }, body: { event_id: result.id } })).body), [true, "small"]);
  assert.deepEqual(picked((await api("POST /api/chats/:chatId/children", { params: { chatId }, body: { text: "", inherit: true } })).body), [false, null]);
});

test("オンのチャットの作業には ultracode を渡し、オフにしたら次の作業から渡さない", async () => {
  const provider = new ScriptedProvider(async () => ({ status: "completed", sessionId: "s1" }));
  const { store, project, runner } = setupCore(provider);
  const chat = store.chats.create({ project_id: project.id, provider: "claude", title: "c", status: "completed", ultracode: true, workflow_size: "medium" });
  await runner.message(chat.id, { text: "1" });
  await until(() => !runner.isBusy(chat.id));
  await runner.message(chat.id, { text: "2", options: { ultracode: false } });
  await until(() => provider.calls.length === 2 && !runner.isBusy(chat.id));
  assert.deepEqual(provider.calls.map((c) => c.ultracode), [{ size: "medium", support: "unknown" }, null]);
});
