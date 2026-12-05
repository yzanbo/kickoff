// API のテスト: 利用者が見ているもの（PUT /api/user-view と、送る指示に添えた送ったときの様子。AI の get_user_view）
import assert from "node:assert/strict";
import { test } from "vitest";
import { userViewSummaryOf } from "@shared/userView/tools";
import type { UserView } from "@shared/userView/types";
import { createAiUserViewTools } from "@/features/userView/core/aiUserView";
import { setup } from "@/app/core/testing/testServer";
import { untilIdle } from "@/features/chat/core/testing";

const DEVICE_TOKEN = "u".repeat(43);
const DEVICE = { authorization: `Bearer ${DEVICE_TOKEN}`, "content-type": "application/json" };

const viewOf = (projectId: number, path: string): UserView => ({
  project_id: projectId,
  panes: [{ area: "プロジェクトのファイル", tab: { kind: "editor", path, worktree: null, line: 3, selection: null } }],
  side: [],
});

test("見ているもの: この Mac の画面のウィンドウが知らせ、AI はそのチャットのウィンドウのいまの様子と、送ったときの様子を読む", async () => {
  const ctx = setup({ features: ["userView", "devices"] });
  const { call, api, store, project, userViews } = ctx;
  const chat = (await api("POST /api/projects/:projectId/chats", { params: { projectId: project.id }, body: { text: "見て", user_view: viewOf(project.id, "sent.ts") } })).body;
  await untilIdle(ctx, chat.id);
  assert.equal((await api("PUT /api/user-view", { body: { window_id: "w1", view: viewOf(project.id, "now.ts"), chat_ids: [chat.id], focused: true } })).status, 204);
  const tools = createAiUserViewTools({ store, userViews }, chat.id);
  const text = tools.read();
  assert.equal(userViewSummaryOf(text), "画面を見ました（エディタ: now.ts）");
  assert.match(text, /エディタ: now\.ts カーソルは 3 行/);
  assert.match(text, /送ったとき.*の様子:\n- プロジェクトのファイル: エディタ: sent\.ts/);
  // 続きを送ると、送ったときの様子が変わる（送信待ち・止めずに伝えるも同じ）
  await api("POST /api/chats/:chatId/messages", { params: { chatId: chat.id }, body: { text: "続き", user_view: viewOf(project.id, "second.ts") } });
  await untilIdle(ctx, chat.id);
  assert.match(tools.read(), /送ったとき.*の様子:\n- プロジェクトのファイル: エディタ: second\.ts/);
  await api("POST /api/chats/:chatId/messages", { params: { chatId: chat.id }, body: { text: "あとで", user_view: viewOf(project.id, "queued.ts"), when: "later" } });
  assert.match(tools.read(), /queued\.ts/);
  // ウィンドウを閉じたら、画面が開いていないと返す
  assert.equal((await api("PUT /api/user-view", { body: { window_id: "w1", view: null, chat_ids: [], focused: false } })).status, 204);
  assert.match(userViewSummaryOf(tools.read()) ?? "", /画面が開いていない/);
  // AI に見せないノートの形は名前・選んだ文を持たない（画面が付けて送ってもルートで落とす）
  const hidden = { project_id: project.id, panes: [{ area: "右の欄", tab: { kind: "ai_hidden_note", path: "秘密.md", selected_text: "鍵", project_id: project.id } }], side: [] };
  assert.equal((await call("PUT", "/api/user-view", { window_id: "w1", view: hidden, chat_ids: [chat.id], focused: true })).status, 204);
  assert.match(tools.read(), /- 右の欄: AI に見せないノート/);
  assert.doesNotMatch(tools.read(), /秘密|鍵/);
  // 形が違えば 400
  assert.equal((await call("PUT", "/api/user-view", { window_id: "w1", view: { project_id: 1, panes: [{ area: "x", tab: { kind: "nope" } }], side: [] }, chat_ids: [], focused: true })).status, 400);
});

test("見ているもの: スマホ（端末）は知らせられず、端末から送った指示の様子は覚えない", async () => {
  const ctx = setup({ features: ["userView", "devices"] });
  const { app, api, store, project, userViews } = ctx;
  store.settings.update({ mobile_enabled: true });
  store.devices.create("Pixel", DEVICE_TOKEN);
  const put = await app.request("/api/user-view", { method: "PUT", headers: DEVICE, body: JSON.stringify({ window_id: "phone", view: viewOf(project.id, "x.ts"), chat_ids: [], focused: true }) });
  assert.equal(put.status, 403);
  const chat = (await api("POST /api/projects/:projectId/chats", { params: { projectId: project.id }, body: { text: "見て" } })).body;
  await untilIdle(ctx, chat.id);
  const sent = await app.request(`/api/chats/${chat.id}/messages`, { method: "POST", headers: DEVICE, body: JSON.stringify({ text: "スマホから", user_view: viewOf(project.id, "phone.ts") }) });
  assert.equal(sent.status, 200);
  await untilIdle(ctx, chat.id);
  assert.equal(userViews.sentFor(chat.id), null);
});
