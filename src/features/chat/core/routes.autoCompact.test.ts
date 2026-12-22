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

test("圧縮だけの実行で圧縮したら、上限が既定なら前の実測を消し（次の枠が分かれば入れ替え）、上限を選んでいれば残す", async () => {
  const { project, store, runner, provider } = setup({ features: ["chat"] });
  /** 実測のあるチャットで圧縮し、残った枠を返す */
  const after = async (tokens: number | null, compact: (chatId: number) => Promise<unknown>) => {
    const chat = store.chats.create({ project_id: project.id, provider: "claude", title: "c", status: "completed", auto_compact_tokens: tokens });
    store.chats.update(chat.id, { session_id: "s1", context_auto_compact_window: tokens ?? 900_000, context_auto_compact_threshold: (tokens ?? 900_000) - 33_000, context_auto_compact_enabled: true });
    await compact(chat.id);
    await until(() => !runner.isBusy(chat.id));
    return store.chats.get(chat.id)!.context_auto_compact_window;
  };
  const byButton = (chatId: number) => runner.compact(chatId);
  const byText = (chatId: number) => runner.message(chatId, { text: "/compact" });
  assert.equal(await after(null, byButton), 900_000, "圧縮できなかったら、前の実測のまま");
  provider.emitCompactOnCompact = true;
  assert.equal(await after(null, byButton), null);
  assert.equal(await after(null, byText), null);
  assert.equal(await after(200_000, byButton), 200_000);
  provider.autoCompactMeasure = { window: 400_000, threshold: 367_000, enabled: true };
  assert.equal(await after(null, byButton), 400_000);
});

test("モデルを変えて送ると、前のモデルのコンテキストの上限と自動圧縮の実測を消す。変えていない・書いていないなら残す", async () => {
  const { call, project, store, runner } = setup({ features: ["chat"] });
  const known = { context_window: 1_000_000, context_auto_compact_window: 400_000, context_auto_compact_threshold: 367_000, context_auto_compact_enabled: true };
  const chat = store.chats.create({ project_id: project.id, provider: "claude", title: "c", status: "completed", model: "opus" });
  /** 上限と実測がある状態で送り、終わったあとの値を返す（偽の AI は上限を知らせない） */
  const after = async (options: object | undefined) => {
    store.chats.update(chat.id, known);
    assert.equal((await call("POST", `/api/chats/${chat.id}/messages`, { text: "続き", ...(options ? { options } : {}) })).status, 200);
    await until(() => !runner.isBusy(chat.id));
    const c = store.chats.get(chat.id)!;
    return [c.context_window, c.context_auto_compact_window, c.context_auto_compact_threshold, c.context_auto_compact_enabled];
  };
  const kept = Object.values(known);
  const cleared = [null, null, null, null];
  assert.deepEqual(await after(undefined), kept);
  assert.deepEqual(await after({}), kept);
  assert.deepEqual(await after({ model: "opus", effort: "low" }), kept);
  assert.deepEqual(await after({ model: "sonnet" }), cleared);
  assert.deepEqual(await after({ model: null }), cleared, "AI の既定のモデルへ戻すのも、変えたことになる");
  assert.deepEqual(await after({ model: null }), kept);
});

test("その AI の一覧にないモデルを既定に直して動かすときも前の上限を消し（AI にも渡さない）、直したあとのモデルで読んだ実測は残す", async () => {
  const { project, store, runner, provider } = setup({ features: ["chat"] });
  provider.models = async () => [{ value: "known", label: "known", description: "", efforts: [], supports_auto_mode: true, supports_fast_mode: false }];
  provider.autoCompactMeasure = { window: 200_000, threshold: 167_000, enabled: true };
  const chat = store.chats.create({ project_id: project.id, provider: "codex", title: "c", status: "completed", model: "gone" });
  store.chats.update(chat.id, { context_window: 1_000_000, context_auto_compact_window: 400_000 });
  await runner.message(chat.id, { text: "続き" });
  await until(() => !runner.isBusy(chat.id));
  const c = store.chats.get(chat.id)!;
  assert.deepEqual([c.model, c.context_window, c.context_auto_compact_window], [null, null, 200_000]);
  assert.equal(provider.lastKnownWindow, null);
});

test("PUT /api/chats/:chatId/auto-compact: 上限を変えて前の上限の実測を消し、並び順は変えずに 1 回だけ知らせる。同じ値なら何もしない", async () => {
  const { api, project, store, bus } = setup({ features: ["chat"] });
  const chat = store.chats.create({ project_id: project.id, provider: "claude", title: "c", status: "completed" });
  store.chats.update(chat.id, { context_window: 1_000_000, context_auto_compact_window: 400_000, context_auto_compact_threshold: 367_000, context_auto_compact_enabled: true });
  let told = 0;
  bus.subscribe((e) => {
    if (e.type === "chat" && e.chat.id === chat.id) told++;
  });
  const put = (tokens: number | null) => api("PUT /api/chats/:chatId/auto-compact", { params: { chatId: chat.id }, body: { auto_compact_tokens: tokens } });
  const same = await put(null);
  assert.deepEqual([same.status, told, same.body.context_auto_compact_window], [200, 0, 400_000]);
  const { body } = await put(200_000);
  assert.deepEqual([body.auto_compact_tokens, body.context_auto_compact_window, body.context_auto_compact_threshold, body.context_auto_compact_enabled], [200_000, null, null, null]);
  assert.deepEqual([body.context_window, body.active_at, told], [1_000_000, chat.active_at, 1]);
  assert.equal((await put(null)).body.auto_compact_tokens, null);
});

test("PUT /api/chats/:chatId/auto-compact: 作業中も変えられ、いまの作業が前の上限で読んだ実測は残さない", async () => {
  const { api, project, store, runner, provider } = setup({ features: ["chat"] });
  const release = provider.hold();
  const run = provider.run.bind(provider);
  let measured: Parameters<typeof run>[1]["autoCompactMeasured"];
  provider.run = (params, cb, signal) => {
    measured = cb.autoCompactMeasured;
    return run(params, cb, signal);
  };
  const chatId: number = (await api("POST /api/projects/:projectId/chats", { params: { projectId: project.id }, body: { text: "x" } })).body.id;
  await until(() => provider.prompts.length === 1);
  assert.equal((await api("PUT /api/chats/:chatId/auto-compact", { params: { chatId }, body: { auto_compact_tokens: 200_000 } })).status, 200);
  assert.ok(runner.isBusy(chatId));
  measured!({ window: 400_000, threshold: 367_000, enabled: true });
  release();
  await until(() => !runner.isBusy(chatId));
  assert.deepEqual([store.chats.get(chatId)!.auto_compact_tokens, store.chats.get(chatId)!.context_auto_compact_window], [200_000, null]);
});

test("PUT /api/chats/:chatId/auto-compact: 範囲の外・知らない欄・渡せない AI への量は 400、アーカイブ済みは 409、スマホは 403", async () => {
  const { call, app, project, store } = setup();
  const chat = store.chats.create({ project_id: project.id, provider: "claude", title: "c", status: "completed" });
  const path = `/api/chats/${chat.id}/auto-compact`;
  for (const body of [{ auto_compact_tokens: 99_999 }, { auto_compact_tokens: 10_000_001 }, {}, { auto_compact_tokens: null, model: "opus" }]) assert.equal((await call("PUT", path, body)).status, 400, JSON.stringify(body));
  const cursor = store.chats.create({ project_id: project.id, provider: "cursor", title: "c", status: "completed" });
  assert.equal((await call("PUT", `/api/chats/${cursor.id}/auto-compact`, { auto_compact_tokens: 200_000 })).status, 400);
  assert.equal((await call("PUT", `/api/chats/${cursor.id}/auto-compact`, { auto_compact_tokens: null })).status, 200);

  const token = "d".repeat(43);
  store.settings.update({ mobile_enabled: true });
  store.devices.create("Pixel 8", token);
  const res = await app.request(path, { method: "PUT", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify({ auto_compact_tokens: 200_000 }) });
  assert.equal(res.status, 403);

  assert.equal((await call("PATCH", `/api/chats/${chat.id}`, { archived: true })).status, 200);
  assert.equal((await call("PUT", path, { auto_compact_tokens: 200_000 })).status, 409);
  assert.equal(store.chats.get(chat.id)!.auto_compact_tokens, null);
});
