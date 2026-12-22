// API のテスト: チャットの自動圧縮の上限（作るときの指定・送る指示に添えた値の扱い）
import assert from "node:assert/strict";
import { test } from "vitest";
import { setup, until } from "@/app/core/testing/testServer";

test("自動圧縮の上限は、チャットを作るときに決められる（省けば既定の順）。範囲の外と、渡せない AI（Cursor）への指定は 400", async () => {
  const { call, api, project, store, runner } = setup({ features: ["chat"] });
  const create = (body: object) => call("POST", `/api/projects/${project.id}/chats`, { text: "x", ...body });
  const made = await create({ options: { auto_compact_tokens: 200_000 } });
  assert.equal(made.status, 201);
  assert.equal(made.body.auto_compact_tokens, 200_000);
  assert.equal((await create({})).body.auto_compact_tokens, null);
  for (const tokens of [99_999, 100_000.5, 10_000_001, "200000"]) assert.equal((await create({ options: { auto_compact_tokens: tokens } })).status, 400, String(tokens));
  const count = store.chats.list().length;
  assert.equal((await api("POST /api/projects/:projectId/chats", { params: { projectId: project.id }, body: { text: "x", provider: "cursor", options: { auto_compact_tokens: 200_000 } } })).status, 400);
  assert.equal(store.chats.list().length, count);
  await until(() => store.chats.list().every((c) => !runner.isBusy(c.id)));
});

test("送る指示・送信待ちに添えた自動圧縮の上限は受け付けず、チャットの値を巻き戻さない", async () => {
  const { call, project, store, runner, provider } = setup({ features: ["chat"] });
  const chat = store.chats.create({ project_id: project.id, provider: "claude", title: "c", status: "completed", auto_compact_tokens: 300_000 });
  const send = (body: object) => call("POST", `/api/chats/${chat.id}/messages`, { text: "続き", ...body });
  assert.equal((await send({ options: { effort: "low", auto_compact_tokens: 100_000 } })).status, 200);
  await until(() => provider.prompts.length === 1 && !runner.isBusy(chat.id));
  assert.deepEqual([store.chats.get(chat.id)!.effort, store.chats.get(chat.id)!.auto_compact_tokens], ["low", 300_000]);

  // ルートの検証を通らずに送信待ちに残っていた値も、チャットの行に書き戻さない
  const stale = { effort: "high" as const, auto_compact_tokens: 100_000 };
  await runner.message(chat.id, { text: "待っていた指示", options: stale });
  await until(() => provider.prompts.length === 2 && !runner.isBusy(chat.id));
  assert.deepEqual([store.chats.get(chat.id)!.effort, store.chats.get(chat.id)!.auto_compact_tokens], ["high", 300_000]);
});
