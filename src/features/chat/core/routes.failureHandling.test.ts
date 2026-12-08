// API のテスト: 失敗の扱い（chats.failure_handling）の移り変わり。既読にする・未読にする・次の作業・自動の再開・起動したときの再開の確かめ
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "vitest";
import { RESUME_PROMPT } from "@shared/chat/prompts";
import { setup, until } from "@/app/core/testing/testServer";

test("本当の失敗: 一番下まで見て既読にしても残り、手で「既読にする」と確認したになる。「未読にする」は値を変えず、次の作業が始まると消える", async () => {
  const { call, api, project, runner, provider, network, store } = setup({ features: ["chat", "settings"] });
  // 自動で再開しない設定の通信の切断 = 人の手が要る失敗
  network.online = false;
  await call("PUT", "/api/settings", { auto_resume_on_reconnect: false });
  provider.networkFailures = 1;
  const chatId = (await api("POST /api/projects/:projectId/chats", { params: { projectId: project.id }, body: { text: "1" } })).body.id;
  await until(() => store.chats.get(chatId)?.status === "failed" && !runner.isBusy(chatId));
  const detail = (await api("GET /api/chats/:chatId", { params: { chatId } })).body.chat;
  assert.deepEqual([detail.status, detail.unread, detail.failure_handling], ["failed", true, null]);
  const activeAt = store.chats.get(chatId)?.active_at;

  // 一番下まで見た（event_id 付き）: 未読の印だけを消し、失敗は残す
  const last = store.events.list(chatId).at(-1)!.id;
  const seen = (await api("POST /api/chats/:chatId/seen", { params: { chatId }, body: { event_id: last } })).body;
  assert.deepEqual([seen.unread, seen.failure_handling], [false, null]);
  // 見出しからまとめて既読にした（keep_failure）: 未読の印だけを消し、失敗は残す
  await api("POST /api/chats/:chatId/unseen", { params: { chatId } });
  const kept = (await api("POST /api/chats/:chatId/seen", { params: { chatId }, body: { keep_failure: true } })).body;
  assert.deepEqual([kept.status, kept.unread, kept.failure_handling], ["failed", false, null]);
  // 未読の印がなくても、手で「既読にする」と確認したにする。最後に動いた時刻は変えない
  const acknowledged = (await api("POST /api/chats/:chatId/seen", { params: { chatId } })).body;
  assert.deepEqual([acknowledged.status, acknowledged.unread, acknowledged.failure_handling], ["failed", false, "acknowledged"]);
  assert.equal(store.chats.get(chatId)?.active_at, activeAt);
  // 未読にする: 値は変えない（確認した失敗を失敗に戻すのは次の失敗だけ）
  const unseen = (await api("POST /api/chats/:chatId/unseen", { params: { chatId } })).body;
  assert.deepEqual([unseen.unread, unseen.failure_handling], [true, "acknowledged"]);

  // 次の作業が始まると消え、また失敗したら、なし（失敗と見せる）から
  provider.networkFailures = 1;
  const release = provider.hold();
  await api("POST /api/chats/:chatId/messages", { params: { chatId }, body: { text: "2" } });
  await until(() => store.chats.get(chatId)?.status === "running");
  assert.equal(store.chats.get(chatId)?.failure_handling, null);
  release();
  await until(() => store.chats.get(chatId)?.status === "failed" && !runner.isBusy(chatId));
  assert.equal(store.chats.get(chatId)?.failure_handling, null);
  // 手で既読にしてから最後まで終われば、なし
  await api("POST /api/chats/:chatId/seen", { params: { chatId } });
  await api("POST /api/chats/:chatId/messages", { params: { chatId }, body: { text: "3" } });
  await until(() => store.chats.get(chatId)?.status === "completed" && !runner.isBusy(chatId));
  assert.equal(store.chats.get(chatId)?.failure_handling, null);
});

test("通信の切断: つながるのを待つ間は「再開を待っている」（既読にしても変えない）。「自動で再開しない」で失敗に戻り、自動で再開したら消える", async () => {
  const { api, project, runner, provider, network, store } = setup({ features: ["chat", "settings"] });
  network.online = false;
  provider.networkFailures = 1;
  const a = (await api("POST /api/projects/:projectId/chats", { params: { projectId: project.id }, body: { text: "a" } })).body.id;
  await until(() => runner.live(a).reconnect !== null);
  assert.deepEqual([store.chats.get(a)?.status, store.chats.get(a)?.failure_handling], ["failed", "awaiting_resume"]);
  // 失敗が残っていないので、既読にしても再開を待ったまま
  assert.equal((await api("POST /api/chats/:chatId/seen", { params: { chatId: a } })).body.failure_handling, "awaiting_resume");
  // 自動で再開しない: 人の手が要るので、失敗と見せる
  assert.equal((await api("DELETE /api/chats/:chatId/reconnect", { params: { chatId: a } })).status, 204);
  assert.equal(store.chats.get(a)?.failure_handling, null);

  // つながって自動で再開したら、作業が始まって消え、最後まで終われば、なし
  provider.networkFailures = 1;
  const b = (await api("POST /api/projects/:projectId/chats", { params: { projectId: project.id }, body: { text: "b" } })).body.id;
  await until(() => runner.live(b).reconnect !== null);
  assert.equal(store.chats.get(b)?.failure_handling, "awaiting_resume");
  network.online = true;
  await until(() => provider.prompts.includes(RESUME_PROMPT) && !runner.isBusy(b));
  assert.deepEqual([store.chats.get(b)?.status, store.chats.get(b)?.failure_handling], ["completed", null]);
});

test("使用枠の上限: 戻る時刻が分かって待つ間は「再開を待っている」、分からなければ失敗", async () => {
  const { api, project, runner, provider, store } = setup({ features: ["chat", "settings"] });
  provider.usageLimits = [new Date(Date.now() + 3_600_000).toISOString(), null];
  const known = (await api("POST /api/projects/:projectId/chats", { params: { projectId: project.id }, body: { text: "1" } })).body.id;
  await until(() => !runner.isBusy(known) && store.chats.get(known)?.status === "failed");
  assert.equal(store.chats.get(known)?.failure_handling, "awaiting_resume");
  const unknown = (await api("POST /api/projects/:projectId/chats", { params: { projectId: project.id }, body: { text: "2" } })).body.id;
  // 戻る時刻を調べても分からなければ、メッセージを送るまで再開しないので失敗
  await until(() => store.events.list(unknown).some((e) => e.type === "notice" && /枠が戻る時刻が分からない/.test(JSON.stringify(e.data))));
  assert.deepEqual([store.chats.get(unknown)?.status, store.chats.get(unknown)?.failure_handling], ["failed", null]);
});

test("起動したときの復旧: 途中で切れた作業・自動の再開を待っていた失敗は失敗と見せ、再開の確かめで止めておくと確認したに、続けると作業が始まって消える", async () => {
  const ids: Record<string, number> = {};
  const { api, store, runner } = setup({
    features: ["chat", "queue"],
    beforeStart: (store, project) => {
      const make = (title: string) => store.chats.create({ project_id: project.id, provider: "claude", title, status: "running", model: null }).id;
      [ids.paused, ids.continued] = [make("止めておく"), make("続ける")];
      store.events.add(ids.continued, { type: "user", text: "調べて", message_uuid: randomUUID() });
      // 前回の終了のとき、つながるのを待っていた失敗（待つ段取りは保存しないので、もう自動では再開しない）
      ids.waiting = store.chats.create({ project_id: project.id, provider: "claude", title: "待っていた", status: "failed", model: null }).id;
      store.chats.update(ids.waiting, { status: "failed", failure_handling: "awaiting_resume" });
      return store.chats.recoverInterrupted("アプリの終了により中断しました");
    },
  });
  for (const id of Object.values(ids)) assert.deepEqual([store.chats.get(id)?.status, store.chats.get(id)?.failure_handling], ["failed", null]);

  await api("POST /api/restart-resumes", { body: { decisions: [{ chat_id: ids.paused, action: "pause" }, { chat_id: ids.continued, action: "continue" }] } });
  // 止めておく: 確認したにする（未読の印はそのまま = ふつうの未読）
  assert.deepEqual([store.chats.get(ids.paused)?.failure_handling, store.chats.get(ids.paused)?.unread], ["acknowledged", true]);
  await until(() => !runner.isBusy(ids.continued) && store.chats.get(ids.continued)?.status === "completed");
  assert.equal(store.chats.get(ids.continued)?.failure_handling, null);
});
