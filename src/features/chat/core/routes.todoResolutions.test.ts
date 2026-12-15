import assert from "node:assert/strict";
import { test } from "vitest";
import { TODO_CONTENT_MAX } from "@shared/ai/todoStatus";
import { collectTodoList, STALE_AFTER_RESULTS } from "@shared/chat/todoList";
import type { BusEvent } from "@shared/foundation/contract";
import { setup, until } from "@/app/core/testing/testServer";

test("POST /api/chats/:chatId/todo-resolutions: 記録して SSE を流し、作業中は 409・不正な入力は 400", async () => {
  const { call, api, project, runner, provider, bus, store } = setup({ features: ["chat", "settings"] });
  const chat = store.chats.create({ project_id: project.id, provider: "gemini", title: "t", status: "completed" });
  const pushed: BusEvent[] = [];
  bus.subscribe((e) => {
    if (e.type === "chat_event" && e.event.chat_id === chat.id) pushed.push(e);
  });

  const res = await api("POST /api/chats/:chatId/todo-resolutions", {
    params: { chatId: chat.id },
    body: {
      items: [
        { session_id: "ses-1", item_id: null, content: "ビルド", resolution: "done" },
        { session_id: null, item_id: "i2", content: "テスト", resolution: "hidden" },
      ],
    },
  });
  assert.equal(res.status, 200);
  assert.equal(res.body.length, 2);
  assert.deepEqual(
    res.body.map((e) => e.data),
    [
      { session_id: "ses-1", item_id: null, content: "ビルド", resolution: "done" },
      { session_id: null, item_id: "i2", content: "テスト", resolution: "hidden" },
    ],
  );
  assert.equal(pushed.length, 2);

  // 不正な入力は 400
  for (const body of [{ items: [] }, { items: [{ session_id: null, item_id: null, content: "", resolution: "done" }] }, { items: [{ session_id: null, item_id: null, content: "x", resolution: "invalid" }] }]) {
    assert.equal((await call("POST", `/api/chats/${chat.id}/todo-resolutions`, body)).status, 400);
  }

  // 作業中は 409
  const release = provider.hold();
  await api("POST /api/chats/:chatId/messages", { params: { chatId: chat.id }, body: { text: "動く" } });
  await until(() => runner.isBusy(chat.id));
  const busyRes = await api("POST /api/chats/:chatId/todo-resolutions", {
    params: { chatId: chat.id },
    body: { items: [{ session_id: "ses-1", item_id: null, content: "ビルド", resolution: "reverted" }] },
  });
  assert.equal(busyRes.status, 409);
  release();
  await until(() => !runner.isBusy(chat.id));
});

test("ProviderCallbacks.todos と索引（INDEX_TYPES）: 重複排除・merge 重ね・tail_turns の索引・remapSession", async () => {
  const { call, api, project, runner, provider, store } = setup({ features: ["chat", "settings"] });
  // 1 ターン目: 同じ中身の連続呼び出しを 1 件に絞り、次のターンで merge: true を重ねる
  provider.todoUpdates = [
    { session_id: "s1", items: [{ id: "1", content: "調べる", status: "in_progress" }, { id: "2", content: "直す", status: "pending" }] },
    { session_id: "s1", items: [{ id: "1", content: "調べる", status: "in_progress" }, { id: "2", content: "直す", status: "pending" }] },
  ];
  const created = await api("POST /api/projects/:projectId/chats", { params: { projectId: project.id }, body: { text: "1 ターン目" } });
  const chatId = created.body.id;
  await until(() => !runner.isBusy(chatId));

  let snapshots = store.events.list(chatId, { types: ["todo_snapshot"] });
  assert.equal(snapshots.length, 1);

  await api("POST /api/chats/:chatId/todo-resolutions", {
    params: { chatId },
    body: { items: [{ session_id: "s1", item_id: "2", content: "直す", resolution: "done" }] },
  });

  // 2 ターン目（末尾を 1 ターンにすると 1 ターン目の todo_snapshot と todo_resolution は index に乗る）
  provider.todoUpdates = [{ session_id: "s1", merge: true, items: [{ id: "1", content: "調べる", status: "completed" }] }];
  await api("POST /api/chats/:chatId/messages", { params: { chatId }, body: { text: "2 ターン目" } });
  await until(() => !runner.isBusy(chatId));

  snapshots = store.events.list(chatId, { types: ["todo_snapshot"] });
  assert.equal(snapshots.length, 2);
  assert.deepEqual((snapshots[1].data as { items: unknown[] }).items, [
    { id: "1", content: "調べる", status: "completed" },
    { id: "2", content: "直す", status: "pending" },
  ]);

  // 3 ターン目を動かすと、2 ターン目までに記録した todo_snapshot と todo_resolution が末尾 1 ターンより前（index）に入る
  provider.todoUpdates = [];
  await api("POST /api/chats/:chatId/messages", { params: { chatId }, body: { text: "3 ターン目" } });
  await until(() => !runner.isBusy(chatId));

  const detail = (await call("GET", `/api/chats/${chatId}?tail_turns=1`)).body as { index: { type: string }[] };
  assert.ok(detail.index.some((e) => e.type === "todo_snapshot"));
  assert.ok(detail.index.some((e) => e.type === "todo_resolution"));

  // セッションの付け替えでも todo_snapshot と todo_resolution が追従する（null の session_id はそのまま）
  await api("POST /api/chats/:chatId/todo-resolutions", {
    params: { chatId },
    body: { items: [{ session_id: null, item_id: null, content: "古い作業", resolution: "hidden" }] },
  });
  store.events.remapSession(chatId, "s1", "s1-new");
  const afterSnapshots = store.events.list(chatId, { types: ["todo_snapshot"] });
  const afterResolutions = store.events.list(chatId, { types: ["todo_resolution"] });
  assert.ok(afterSnapshots.every((e) => e.type === "todo_snapshot" && e.data.session_id === "s1-new"));
  assert.equal(afterResolutions[0].type === "todo_resolution" && afterResolutions[0].data.session_id, "s1-new");
  assert.equal(afterResolutions[1].type === "todo_resolution" && afterResolutions[1].data.session_id, null);
});

test("todoSnapshot と todo-resolutions: 空の項目を除き上限超の文を丸めて保存するため 400 にならず手で片付けられる", async () => {
  const { call, api, project, runner, provider, store } = setup({ features: ["chat", "settings"] });
  const tooLong = "x".repeat(TODO_CONTENT_MAX + 123);
  const clipped = "x".repeat(TODO_CONTENT_MAX);
  provider.todoUpdates = [
    {
      session_id: "s-long",
      items: [
        { id: "blank", content: "  ", status: "failed" },
        { id: "over", content: tooLong, status: "failed" },
      ],
    },
  ];
  const created = await api("POST /api/projects/:projectId/chats", { params: { projectId: project.id }, body: { text: "境界確認" } });
  const chatId = created.body.id;
  await until(() => !runner.isBusy(chatId));

  const snapshots = store.events.list(chatId, { types: ["todo_snapshot"] });
  assert.equal(snapshots.length, 1);
  assert.deepEqual((snapshots[0].data as { items: unknown[] }).items, [{ id: "over", content: clipped, status: "failed" }]);

  // 丸められた文そのままなら 200 で片付けられ、上限超を直接送ると 400 で弾く
  const okRes = await api("POST /api/chats/:chatId/todo-resolutions", {
    params: { chatId },
    body: { items: [{ session_id: "s-long", item_id: "over", content: clipped, resolution: "done" }] },
  });
  assert.equal(okRes.status, 200);
  const tooLongRes = await call("POST", `/api/chats/${chatId}/todo-resolutions`, {
    items: [{ session_id: "s-long", item_id: "over", content: `${clipped}a`, resolution: "done" }],
  });
  assert.equal(tooLongRes.status, 400);
});

test("ProviderCallbacks.todos: 空 session_id は無視し、AI 戻しと stale 経過後だけは同一内容でも 1 回再記録する", async () => {
  const { api, project, runner, provider, store } = setup({ features: ["chat", "settings"] });
  // 1) 空 session_id は記録しない + 初回一覧を残す
  provider.todoUpdates = [
    { session_id: "", items: [{ id: "0", content: "無視", status: "pending" }] },
    { session_id: "s1", items: [{ id: "1", content: "進める作業", status: "in_progress" }] },
  ];
  const created = await api("POST /api/projects/:projectId/chats", { params: { projectId: project.id }, body: { text: "1 ターン目" } });
  const chatId = created.body.id;
  await until(() => !runner.isBusy(chatId));
  assert.equal(store.events.list(chatId, { types: ["todo_snapshot"] }).length, 1);

  // 2) AI 切り替え → 別セッション → 元の AI へ戻し、同じ内容を同じターン内に 2 回送っても 1 回だけ再記録される（merge: true 同内容も含む）
  store.events.add(chatId, { type: "provider_switched", from: "gemini", to: "codex" });
  store.events.add(chatId, { type: "provider_switched", from: "codex", to: "gemini" });
  provider.todoUpdates = [
    { session_id: "s1", merge: true, items: [{ id: "1", content: "進める作業", status: "in_progress" }] },
    { session_id: "s1", items: [{ id: "1", content: "進める作業", status: "in_progress" }] },
  ];
  await api("POST /api/chats/:chatId/messages", { params: { chatId }, body: { text: "戻し後" } });
  await until(() => !runner.isBusy(chatId));
  assert.equal(store.events.list(chatId, { types: ["todo_snapshot"] }).length, 2);
  assert.deepEqual(collectTodoList(store.events.list(chatId)).items.map((t) => t.content), ["進める作業"]);

  // 3) stale 未満（途中のターン）では同一内容を再送しても増えず、STALE_AFTER_RESULTS を超えたターンだけ再記録して復帰する
  for (let i = 0; i < STALE_AFTER_RESULTS - 1; i++) {
    provider.todoUpdates = [];
    await api("POST /api/chats/:chatId/messages", { params: { chatId }, body: { text: `経過 ${i}` } });
    await until(() => !runner.isBusy(chatId));
  }
  // まだ stale 未満: 同じ内容の再送は重複排除される
  provider.todoUpdates = [{ session_id: "s1", items: [{ id: "1", content: "進める作業", status: "in_progress" }] }];
  await api("POST /api/chats/:chatId/messages", { params: { chatId }, body: { text: "まだ stale 前" } });
  await until(() => !runner.isBusy(chatId));
  assert.equal(store.events.list(chatId, { types: ["todo_snapshot"] }).length, 2);
  assert.deepEqual(collectTodoList(store.events.list(chatId)).stale.map((t) => t.content), ["進める作業"]);

  // 上の 1 ターンも含め STALE_AFTER_RESULTS 回を超えるターンが完了済み → ここで同内容再送すると再記録されて「いまの作業」へ復帰
  provider.todoUpdates = [
    { session_id: "s1", items: [{ id: "1", content: "進める作業", status: "in_progress" }] },
    { session_id: "s1", items: [{ id: "1", content: "進める作業", status: "in_progress" }] },
  ];
  await api("POST /api/chats/:chatId/messages", { params: { chatId }, body: { text: "stale 後の再送" } });
  await until(() => !runner.isBusy(chatId));
  assert.equal(store.events.list(chatId, { types: ["todo_snapshot"] }).length, 3);
  const afterStale = collectTodoList(store.events.list(chatId));
  assert.deepEqual(afterStale.items.map((t) => t.content), ["進める作業"]);
  assert.deepEqual(afterStale.stale, []);
});
