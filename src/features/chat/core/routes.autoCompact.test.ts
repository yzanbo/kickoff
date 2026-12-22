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

test("自動圧縮の実測: 作業中に知らせた枠・始まる位置・有効かをチャットに残し、同じ値なら書き直さない", async () => {
  const { api, project, store, runner, provider, bus } = setup({ features: ["chat"] });
  provider.autoCompactMeasure = { window: 400_000, threshold: 367_000, enabled: true };
  const chatId: number = (await api("POST /api/projects/:projectId/chats", { params: { projectId: project.id }, body: { text: "x" } })).body.id;
  await until(() => !runner.isBusy(chatId));
  const measured = () => {
    const c = store.chats.get(chatId)!;
    return [c.context_auto_compact_window, c.context_auto_compact_threshold, c.context_auto_compact_enabled];
  };
  assert.deepEqual(measured(), [400_000, 367_000, true]);

  // 読んだ値が変わったら入れ替える。作業の終わりを待たずに知らせる
  const seen: (number | null)[] = [];
  bus.subscribe((e) => {
    if (e.type === "chat" && e.chat.id === chatId) seen.push(e.chat.context_auto_compact_window);
  });
  provider.autoCompactMeasure = { window: 200_000, threshold: null, enabled: false };
  const release = provider.hold();
  await api("POST /api/chats/:chatId/messages", { params: { chatId }, body: { text: "続き" } });
  await until(() => seen.includes(200_000));
  assert.ok(runner.isBusy(chatId));
  release();
  await until(() => !runner.isBusy(chatId));
  assert.deepEqual(measured(), [200_000, null, false]);
});

test("自動圧縮の実測: 作業を始めたあとに上限・モデルが変わっていたら、変わる前の設定で読んだ値を残さない", async () => {
  const { project, store, runner, provider } = setup({ features: ["chat"] });
  const run = provider.run.bind(provider);
  for (const change of [{ auto_compact_tokens: 200_000 }, { model: "opus" }] as const) {
    const chat = store.chats.create({ project_id: project.id, provider: "claude", title: "c", status: "completed" });
    // 作業を始めてから、枠を読み終えるまでの間に変わった
    provider.run = (params, cb, signal) => {
      store.chats.update(chat.id, change);
      return run(params, cb, signal);
    };
    provider.autoCompactMeasure = { window: 400_000, threshold: 367_000, enabled: true };
    await runner.message(chat.id, { text: "続き" });
    await until(() => !runner.isBusy(chat.id));
    assert.equal(store.chats.get(chat.id)!.context_auto_compact_window, null, JSON.stringify(change));
  }
});
