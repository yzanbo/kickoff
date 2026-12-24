import assert from "node:assert/strict";
import { test } from "vitest";
import { BASE_CHAT_OPTIONS } from "@shared/settings/testing";
import { setup, until } from "@/app/core/testing/testServer";
import { chatOf, eventsOf, isBusy } from "@/features/chat/core/testing";

test("引き継ぎの状態を返し、古い区切りや未確認の再送を断る", async () => {
  const { call, api, store, project, provider } = setup({ features: ["providerSwitch"] });
  const chat = store.chats.create({ project_id: project.id, provider: "claude", title: "c", status: "completed" });
  const switched = store.providerSwitch.commit({ chatId: chat.id, expectedProvider: "claude", target: "codex", options: BASE_CHAT_OPTIONS, context: "会話の資料", state: "ready", error: null, attachments: [], expectedLastEventId: null, afterEventId: null, currentLastEventId: null, queueWasPaused: false });
  store.chatProviderHandoffs.claim(chat.id, switched.event.id, "codex");
  store.chatProviderHandoffs.markUncertain(chat.id, switched.event.id, "受信不明");
  const state = await call("GET", `/api/chats/${chat.id}/provider-handoff`);
  assert.equal(state.body.state, "uncertain");
  assert.equal(state.body.event_id, switched.event.id);
  assert.equal(state.body.context, "会話の資料");
  const detail = await call("GET", `/api/chats/${chat.id}/provider-handoff/${switched.event.id}`);
  assert.equal(detail.body.event.data.handoff_context, "会話の資料");
  assert.equal(detail.body.pending.state, "uncertain");
  const other = store.chats.create({ project_id: project.id, provider: "claude", title: "別", status: "completed" });
  assert.equal((await api("GET /api/chats/:chatId/provider-handoff/:eventId", { params: { chatId: other.id, eventId: switched.event.id } })).status, 404);
  assert.equal((await api("POST /api/chats/:chatId/provider-handoff/retry", { params: { chatId: chat.id }, body: { event_id: switched.event.id } })).status, 409);
  assert.equal((await call("POST", `/api/chats/${chat.id}/provider-handoff/confirm-resend`, { event_id: switched.event.id })).status, 400);
  assert.equal((await api("POST /api/chats/:chatId/provider-handoff/confirm-resend", { params: { chatId: chat.id }, body: { event_id: switched.event.id + 1, confirm_duplicate_risk: true } })).status, 409);
  assert.equal(store.chatProviderHandoffs.get(chat.id)?.state, "uncertain");
  assert.equal(provider.prompts.length, 0);
  assert.equal((await api("GET /api/chats/:chatId/provider-handoff", { params: { chatId: 999999 } })).status, 404);
});

test("準備に失敗した引き継ぎは同じ区切りで再試行できる", async () => {
  const { api, store, project } = setup({ features: ["providerSwitch"] });
  const chat = store.chats.create({ project_id: project.id, provider: "claude", title: "c", status: "completed" });
  const switched = store.providerSwitch.commit({ chatId: chat.id, expectedProvider: "claude", target: "codex", options: BASE_CHAT_OPTIONS, context: "Git の状態だけ", state: "blocked", error: "準備に失敗", attachments: [], expectedLastEventId: null, afterEventId: null, currentLastEventId: null, queueWasPaused: false });
  assert.equal((await api("POST /api/chats/:chatId/provider-handoff/retry", { params: { chatId: chat.id }, body: { event_id: switched.event.id + 1 } })).status, 409);
  assert.equal((await api("POST /api/chats/:chatId/provider-handoff/retry", { params: { chatId: chat.id }, body: { event_id: switched.event.id } })).status, 200);
  assert.equal(store.chatProviderHandoffs.get(chat.id)?.state, "ready");
});

test("AI の切り替えは確認した条件が変わったら拒否し、再確認後に確定する", async () => {
  const ctx = setup({ features: ["providerSwitch"] });
  const { api, store, project, provider } = ctx;
  const chat = store.chats.create({ project_id: project.id, provider: "claude", title: "c", status: "completed" });
  const first = await api("GET /api/chats/:chatId/provider-switch", { params: { chatId: chat.id }, query: { target: "codex" } });
  assert.equal(first.status, 200);
  assert.equal(first.body.from, "claude");
  assert.equal(first.body.to, "codex");
  assert.equal(first.body.queued_ids.length, 0);
  await api("POST /api/chats/:chatId/messages", { params: { chatId: chat.id }, body: { text: "待ち", hold: true, when: "later" } });
  await api("POST /api/chats/:chatId/queue", { params: { chatId: chat.id }, body: { commands: [{ op: "set_paused", paused: true }] } });
  assert.equal((await api("POST /api/chats/:chatId/provider-switch", { params: { chatId: chat.id }, body: { target: "codex", confirmation: first.body.confirmation } })).status, 409);
  assert.equal((await chatOf(ctx, chat.id)).provider, "claude");
  const next = await api("GET /api/chats/:chatId/provider-switch", { params: { chatId: chat.id }, query: { target: "codex" } });
  assert.equal(next.body.queued_ids.length, 1);
  const result = await api("POST /api/chats/:chatId/provider-switch", { params: { chatId: chat.id }, body: { target: "codex", confirmation: next.body.confirmation } });
  assert.equal(result.status, 200);
  assert.equal(result.body.chat.provider, "codex");
  assert.equal(store.chatProviderHandoffs.get(chat.id)?.state, "ready");
  assert.equal(provider.prompts.length, 0);
});

test("切り替えの準備中に権限の既定が変わったら確定しない", async () => {
  const ctx = setup({ features: ["providerSwitch"] });
  const { api, store, project, provider } = ctx;
  const chat = store.chats.create({ project_id: project.id, provider: "claude", title: "c", status: "completed" });
  const preview = await api("GET /api/chats/:chatId/provider-switch", { params: { chatId: chat.id }, query: { target: "codex" } });
  const originalStatus = provider.status.bind(provider);
  let release!: () => void;
  let entered!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  const started = new Promise<void>((resolve) => { entered = resolve; });
  provider.status = async () => { entered(); await gate; return originalStatus(); };
  const switching = api("POST /api/chats/:chatId/provider-switch", { params: { chatId: chat.id }, body: { target: "codex", confirmation: preview.body.confirmation } });
  await started;
  store.settings.update({ provider_chat_defaults: { codex: { model: null, effort: null, permission_mode: "auto", fast_mode: false, auto_compact_tokens: null } } });
  release();
  assert.equal((await switching).status, 409);
  assert.equal((await chatOf(ctx, chat.id)).provider, "claude");
  assert.equal(store.chatProviderHandoffs.get(chat.id), undefined);
});

test("同じチャットで AI を切り替えて続け、元の AI に戻したときは前のセッションを再開する", async () => {
  const ctx = setup({ features: ["providerSwitch"] });
  const { api, store, project, provider } = ctx;
  const chat = store.chats.create({ project_id: project.id, provider: "claude", title: "c", status: "completed" });
  const send = async (text: string, count: number) => {
    assert.equal((await api("POST /api/chats/:chatId/messages", { params: { chatId: chat.id }, body: { text } })).status, 200);
    await until(async () => !(await isBusy(ctx, chat.id)) && provider.prompts.length === count);
  };
  const change = async (target: "claude" | "codex") => {
    const preview = await api("GET /api/chats/:chatId/provider-switch", { params: { chatId: chat.id }, query: { target: target } });
    assert.equal(preview.status, 200);
    assert.equal((await api("POST /api/chats/:chatId/provider-switch", { params: { chatId: chat.id }, body: { target, confirmation: preview.body.confirmation } })).status, 200);
  };
  await send("最初の話", 1);
  await change("codex");
  assert.equal(provider.prompts.length, 1);
  await send("Codex への指示", 2);
  assert.match(provider.lastTurnContext ?? "", /最初の話/);
  await change("claude");
  await send("続きをお願い", 3);
  assert.equal(provider.resumes[2], "s1");
  assert.match(provider.lastTurnContext ?? "", /Codex への指示/);
  assert.doesNotMatch(provider.lastTurnContext ?? "", /最初の話/);
  assert.equal((await eventsOf(ctx, chat.id)).filter((event) => event.type === "provider_switched").length, 2);
});

test("切り替えたあと何も送っていなければ、確認して元の AI に戻せる（受信不明なら断る）", async () => {
  const { call, api, store, project, provider } = setup({ features: ["providerSwitch"] });
  const chat = store.chats.create({ project_id: project.id, provider: "claude", title: "c", status: "completed" });
  const url = `/api/chats/${chat.id}/provider-switch`;
  const toCodex = await api("GET /api/chats/:chatId/provider-switch", { params: { chatId: chat.id }, query: { target: "codex" } });
  assert.equal((await api("POST /api/chats/:chatId/provider-switch", { params: { chatId: chat.id }, body: { target: "codex", confirmation: toCodex.body.confirmation } })).status, 200);
  const firstEventId = store.chatProviderHandoffs.get(chat.id)!.eventId;
  const back = await api("GET /api/chats/:chatId/provider-switch", { params: { chatId: chat.id }, query: { target: "claude" } });
  assert.equal(back.status, 200);
  const result = await api("POST /api/chats/:chatId/provider-switch", { params: { chatId: chat.id }, body: { target: "claude", confirmation: back.body.confirmation } });
  assert.equal(result.status, 200);
  assert.equal(result.body.chat.provider, "claude");
  const old = store.events.get(firstEventId);
  assert.equal(old?.type === "provider_switched" && old.data.handoff_status, "superseded");
  const pending = store.chatProviderHandoffs.get(chat.id)!;
  assert.equal(pending.provider, "claude");
  store.chatProviderHandoffs.claim(chat.id, pending.eventId, "claude");
  store.chatProviderHandoffs.markUncertain(chat.id, pending.eventId, "受信不明");
  const refused = await call("GET", `${url}?target=codex`);
  assert.equal(refused.status, 409);
  assert.match(refused.body.error, /受け取ったか確認/);
  assert.equal(provider.prompts.length, 0);
});

test("AI を切り替えると、自動圧縮の上限は替えた先の AI の既定になる（元の AI の値は残さない）", async () => {
  const { store, project } = setup({ features: ["providerSwitch"] });
  const chat = store.chats.create({ project_id: project.id, provider: "claude", title: "c", status: "completed", auto_compact_tokens: 200_000 });
  const commit = (expectedProvider: "claude" | "codex", target: "claude" | "codex", auto_compact_tokens: number | null) =>
    store.providerSwitch.commit({ chatId: chat.id, expectedProvider, target, options: { ...BASE_CHAT_OPTIONS, auto_compact_tokens }, context: "資料", state: "ready", error: null, attachments: [], expectedLastEventId: store.events.list(chat.id).at(-1)?.id ?? null, afterEventId: null, currentLastEventId: store.events.list(chat.id).at(-1)?.id ?? null, queueWasPaused: false });
  assert.equal(commit("claude", "codex", 300_000).chat.auto_compact_tokens, 300_000);
  assert.equal(commit("codex", "claude", null).chat.auto_compact_tokens, null);
});

test("ultracode と規模は、AI を切り替えるとオフと「既定」に戻り、元の AI に戻してもオフのまま", async () => {
  const { store, project } = setup({ features: ["providerSwitch"] });
  const chat = store.chats.create({ project_id: project.id, provider: "claude", title: "c", status: "completed", ultracode: true, workflow_size: "large" });
  const commit = (expectedProvider: "claude" | "codex", target: "claude" | "codex") => {
    const last = store.events.list(chat.id).at(-1)?.id ?? null;
    const { chat: switched } = store.providerSwitch.commit({ chatId: chat.id, expectedProvider, target, options: BASE_CHAT_OPTIONS, context: "資料", state: "ready", error: null, attachments: [], expectedLastEventId: last, afterEventId: null, currentLastEventId: last, queueWasPaused: false });
    return [switched.provider, switched.ultracode, switched.workflow_size];
  };
  assert.deepEqual(commit("claude", "codex"), ["codex", false, null]);
  assert.deepEqual(commit("codex", "claude"), ["claude", false, null]);
});
