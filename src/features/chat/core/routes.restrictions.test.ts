import assert from "node:assert/strict";
import { test } from "vitest";
import { DEVICE_FORBIDDEN } from "@shared/foundation/api/deviceRefusals";
import { gatedScript, ScriptedProvider } from "@/features/ai/core/testing";
import { setup, until } from "@/app/core/testing/testServer";

const DEVICE_TOKEN = "d".repeat(43);
const DEVICE = { authorization: `Bearer ${DEVICE_TOKEN}` };

test("PUT /api/chats/:chatId/restrictions: 1 項目・2 項目変更で保存・notice 記録・SSE 同期し、active_at と failure_handling は変えない", async () => {
  const { api, store, bus, project } = setup({ features: ["chat"] });
  const chat = store.chats.create({ project_id: project.id, provider: "claude", title: "テスト", status: "failed", sandbox_enabled: true, edit_scope_enabled: true });
  store.chats.update(chat.id, { failure_handling: "acknowledged" });
  const before = store.chats.get(chat.id)!;

  const events: { type: string }[] = [];
  const unsub = bus.subscribe((e) => events.push(e));
  try {
    const res1 = await api("PUT /api/chats/:chatId/restrictions", { params: { chatId: chat.id }, body: { sandbox_enabled: false } });
    assert.equal(res1.status, 200);
    assert.equal(res1.body.sandbox_enabled, false);
    assert.equal(res1.body.edit_scope_enabled, true);
    assert.equal(res1.body.active_at, before.active_at);
    assert.equal(res1.body.failure_handling, "acknowledged");

    // DB に notice（restrictions_changed: true）が記録され、SSE で chat → chat_event が配信される
    const notices1 = store.events.list(chat.id).filter((e) => e.type === "notice");
    assert.equal(notices1.length, 1);
    assert.equal(notices1[0].data.message, "コマンドのサンドボックスをオフにしました（次の送信から反映されます）");
    assert.equal(notices1[0].data.restrictions_changed, true);
    const chatEvents1 = events.filter((e) => e.type === "chat" || e.type === "chat_event");
    assert.deepEqual(
      chatEvents1.map((e) => e.type),
      ["chat", "chat_event"],
    );

    // 2 項目同時変更
    events.length = 0;
    const res2 = await api("PUT /api/chats/:chatId/restrictions", { params: { chatId: chat.id }, body: { sandbox_enabled: true, edit_scope_enabled: false } });
    assert.equal(res2.status, 200);
    assert.equal(res2.body.sandbox_enabled, true);
    assert.equal(res2.body.edit_scope_enabled, false);
    const notices2 = store.events.list(chat.id).filter((e) => e.type === "notice");
    assert.equal(notices2.length, 2);
    assert.equal(notices2[1].data.message, "コマンドのサンドボックスをオン、編集先の制限をオフにしました（次の送信から反映されます）");
    assert.equal(notices2[1].data.restrictions_changed, true);
  } finally {
    unsub();
  }
});

test("PUT /api/chats/:chatId/restrictions: 値が同じ場合は no-op で 200 を返し notice も SSE も出さない", async () => {
  const { api, store, bus, project } = setup({ features: ["chat"] });
  const chat = store.chats.create({ project_id: project.id, provider: "claude", title: "同じ値", status: "completed", sandbox_enabled: true, edit_scope_enabled: false });
  const events: { type: string }[] = [];
  const unsub = bus.subscribe((e) => events.push(e));
  try {
    const res = await api("PUT /api/chats/:chatId/restrictions", { params: { chatId: chat.id }, body: { sandbox_enabled: true, edit_scope_enabled: false } });
    assert.equal(res.status, 200);
    assert.equal(res.body.sandbox_enabled, true);
    assert.equal(res.body.edit_scope_enabled, false);
    assert.equal(store.events.list(chat.id).length, 0);
    assert.equal(events.length, 0);
  } finally {
    unsub();
  }
});

test("PUT /api/chats/:chatId/restrictions: 不正入力・未存在・未対応 AI の検証（DB 上オフからのオン復旧と編集先変更は通す）", async () => {
  const { call, api, store, project } = setup({ features: ["chat"] });
  const chat = store.chats.create({ project_id: project.id, provider: "claude", title: "通常", status: "completed" });
  // 404
  assert.equal((await call("PUT", "/api/chats/99999/restrictions", { sandbox_enabled: false })).status, 404);
  // 400: 空・未知のキー・型不正
  assert.equal((await call("PUT", `/api/chats/${chat.id}/restrictions`, {})).status, 400);
  assert.equal((await call("PUT", `/api/chats/${chat.id}/restrictions`, { sandbox_enabled: false, unknown: true })).status, 400);
  assert.equal((await call("PUT", `/api/chats/${chat.id}/restrictions`, { sandbox_enabled: "false" })).status, 400);

  // sandbox_off 未対応 AI（cursor）
  const unsupported = store.chats.create({ project_id: project.id, provider: "cursor", title: "未対応", status: "completed", sandbox_enabled: false, edit_scope_enabled: true });
  // オフ指定は、現在の値が false でも no-op より先に 400 で拒否する
  const denyOff = await call("PUT", `/api/chats/${unsupported.id}/restrictions`, { sandbox_enabled: false });
  assert.equal(denyOff.status, 400);
  assert.match(denyOff.body.error, /サンドボックスをオフにする設定にまだ対応していません/);
  // 編集先の制限の変更は通す
  const editOff = await api("PUT /api/chats/:chatId/restrictions", { params: { chatId: unsupported.id }, body: { edit_scope_enabled: false } });
  assert.equal(editOff.status, 200);
  assert.equal(editOff.body.edit_scope_enabled, false);
  // DB 上オフの既存チャットをオンへ戻して復旧できる
  const recoverOn = await api("PUT /api/chats/:chatId/restrictions", { params: { chatId: unsupported.id }, body: { sandbox_enabled: true } });
  assert.equal(recoverOn.status, 200);
  assert.equal(recoverOn.body.sandbox_enabled, true);
});

test("PUT /api/chats/:chatId/restrictions: 作業中・アーカイブ済み・共通・［AI で整える］は値が同じでも 409 で拒否する", async () => {
  const { gates, script } = gatedScript();
  const provider = new ScriptedProvider(script);
  const { call, api, store, project } = setup({ features: ["chat"], provider });
  // 作業中（値が同じでも 409）
  const started = await api("POST /api/projects/:projectId/chats", { params: { projectId: project.id }, body: { text: "作業中" } });
  await until(() => gates.length === 1);
  const busyRes = await call("PUT", `/api/chats/${started.body.id}/restrictions`, { sandbox_enabled: true });
  assert.equal(busyRes.status, 409);
  gates[0]();
  await until(() => store.chats.get(started.body.id)?.status === "completed");

  // アーカイブ済み（値が同じでも 409）
  const archived = store.chats.create({ project_id: project.id, provider: "claude", title: "書庫", status: "completed" });
  store.chats.archive(archived.id, true);
  assert.equal((await call("PUT", `/api/chats/${archived.id}/restrictions`, { sandbox_enabled: true })).status, 409);

  // 共通プロジェクト（値が同じでも 409）
  const common = store.projects.create({ name: "共通", repo_path: `${project.repo_path}-common`, provider: "claude", kind: "common" });
  const commonChat = store.chats.create({ project_id: common.id, provider: "claude", title: "共通チャット", status: "completed" });
  assert.equal((await call("PUT", `/api/chats/${commonChat.id}/restrictions`, { sandbox_enabled: true })).status, 409);

  // ［AI で整える］（untracked_only: true。値が同じでも 409）
  const untracked = store.chats.create({ project_id: project.id, provider: "claude", title: "整える", status: "completed", untracked_only: true });
  assert.equal((await call("PUT", `/api/chats/${untracked.id}/restrictions`, { sandbox_enabled: true })).status, 409);
});

test("PUT /api/chats/:chatId/restrictions: 外部端末（スマホ）からの変更は 403 で拒否する", async () => {
  const { app, store, project } = setup();
  store.settings.update({ mobile_enabled: true });
  store.devices.create("Pixel 8", DEVICE_TOKEN);
  const chat = store.chats.create({ project_id: project.id, provider: "claude", title: "端末テスト", status: "completed" });

  const res = await app.request(`/api/chats/${chat.id}/restrictions`, {
    method: "PUT",
    headers: { ...DEVICE, "content-type": "application/json" },
    body: JSON.stringify({ sandbox_enabled: false }),
  });
  assert.equal(res.status, 403);
  assert.equal(((await res.json()) as { code: string }).code, DEVICE_FORBIDDEN);
  assert.equal(store.chats.get(chat.id)?.sandbox_enabled, true);
});
