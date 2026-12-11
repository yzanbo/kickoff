// API のテスト: 通知の判断（だれも見ていなければ、この Mac の通知とつないだ端末のプッシュへ）と、見ているものの知らせ
import assert from "node:assert/strict";
import { test } from "vitest";
import type { Approval } from "@shared/chat/approvalTypes";
import { notifyToolGroup } from "@/features/notifications/core/tools";
import { AiToolRegistry } from "@/foundation/core/aiTools/registry";
import { callTool, testTurn } from "@/foundation/core/testing/toolCalls";
import { until } from "@/app/core/testing/testCore";
import { setup, watchTools } from "@/app/core/testing/testServer";
import { chatOf, noticesOf } from "@/features/chat/core/testing";

const approval = (chatId: number, projectId: number, patch: Partial<Approval> = {}): Approval => ({
  id: `a${chatId}`,
  chat_id: chatId,
  project_id: projectId,
  kind: "permission",
  tool_name: "Bash",
  input: {},
  can_remember: true,
  created_at: new Date().toISOString(),
  ...patch,
});

function withChat() {
  const ctx = setup({ features: ["notifications", "chat", "devices", "settings", "worktrees", "userView"] });
  // 端末から見ているものを知らせるテストのため、スマホ連携をオンにする
  ctx.store.settings.update({ mobile_enabled: true });
  const chat = ctx.store.chats.create({ project_id: ctx.project.id, provider: "claude", title: "調査", status: "running" });
  // 1 回の実行が終わった（殻の onTurnEnded が通知に渡すのと同じ関数）
  const finish = (status: "completed" | "failed" = "completed") => {
    ctx.store.chats.update(chat.id, { status, ...(status === "failed" ? { error: "落ちました" } : {}) });
    ctx.notifications.turnEnded(chat.id, status);
  };
  return { ...ctx, chat, finish };
}

test("通知: 作業中から終わった・失敗・回答待ち・CI の失敗を、この Mac の通知に出す（作業中のまま・終わったままの更新では出さない）", async () => {
  const { chat, finish, bus, project, notifyFake, store } = withChat();
  finish();
  finish("failed");
  store.chats.update(chat.id, { title: "調査 2" });
  bus.publish({ type: "approval", approval: approval(chat.id, project.id) });
  bus.publish({ type: "ci_failed", failure: { project_id: project.id, run_id: 9, workflow: "test", number: 3, branch: "main", title: "fix", url: "https://example.com" } });
  assert.deepEqual(
    notifyFake.notified.map((n) => [n.kind, n.title]),
    [
      ["completed", "✓ 完了: 調査"],
      ["failed", "✕ 失敗: 調査"],
      ["approval", "回答待ち: 調査 2"],
      ["ci_failed", "✕ CI が落ちました: main"],
    ],
  );
  assert.match(notifyFake.notified[1].body, /落ちました/);
  assert.deepEqual(notifyFake.notified[3].target, { kind: "ci", project_id: project.id, run_id: 9 });
});

test("通知: 登録した行を作業が終わるたびに読み、完了の本文に添える（失敗のときも読むが添えない）", async () => {
  const { chat, finish, notifications, notifyFake, project } = withChat();
  const asked: number[] = [];
  notifications.addTurnNote((chatId) => {
    asked.push(chatId);
    return asked.length === 1 ? "タスク 0007 は確認待ちです" : null;
  });
  finish();
  finish("failed");
  finish();
  assert.deepEqual(asked, [chat.id, chat.id, chat.id]);
  assert.deepEqual(
    notifyFake.notified.map((n) => n.body),
    [`${project.name} ・ AI の作業が終わりました\nタスク 0007 は確認待ちです`, `${project.name} ・ 落ちました`, `${project.name} ・ AI の作業が終わりました`],
  );
});

test("通知: 見ている人には送らず、見ていない人にだけ送る（この Mac で見ていれば Mac の通知は出さず、見ていない端末にはプッシュ。端末で見ていれば、その端末には送らない）", async () => {
  const { app, api, chat, finish, bus, project, notifyFake, store } = withChat();
  const token = "d".repeat(40);
  const pixel = store.devices.create("Pixel", token);
  store.devices.setPush(pixel.id, { kind: "expo", token: "ExponentPushToken[p]" });
  // この Mac で見ている: Mac の通知は出さず、見ていない端末にはプッシュ
  assert.equal((await api("PUT /api/viewing", { body: { chat_id: chat.id, ci_project_id: project.id } })).status, 204);
  finish();
  bus.publish({ type: "ci_failed", failure: { project_id: project.id, run_id: 1, workflow: "w", number: 1, branch: "b", title: "t", url: "u" } });
  assert.equal(notifyFake.notified.length, 0);
  assert.deepEqual(notifyFake.pushed.map((p) => p.body), ["終わりました"]);
  await api("PUT /api/viewing", { body: { chat_id: null, ci_project_id: null } });

  // 端末で見ている: その端末には送らず、この Mac には出す
  const put = await app.request("/api/viewing", { method: "PUT", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify({ chat_id: chat.id, ci_project_id: null }) });
  assert.equal(put.status, 204);
  finish();
  assert.deepEqual(notifyFake.notified.map((n) => n.kind), ["completed"]);
  assert.equal(notifyFake.pushed.length, 1);
});

test("通知の announce（スマホで頼んだ片付けの結果）: 見ているかによらず、この Mac の通知と端末のプッシュの両方に送る", async () => {
  const { app, api, chat, project, notifyFake, store, notifications } = withChat();
  const token = "e".repeat(40);
  const pixel = store.devices.create("Pixel", token);
  store.devices.setPush(pixel.id, { kind: "expo", token: "ExponentPushToken[r]" });
  // この Mac も端末も、そのチャットを見ている
  await api("PUT /api/viewing", { body: { chat_id: chat.id, ci_project_id: null } });
  const viewing = { method: "PUT", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify({ chat_id: chat.id, ci_project_id: null }) };
  assert.equal((await app.request("/api/viewing", viewing)).status, 204);
  const target = { kind: "chat" as const, project_id: project.id, chat_id: chat.id };
  notifications.announce({ kind: "pr_cleanup", target, title: "✓ PR #3「調査」の片付け", body: "p ・ 片付けました", push: { title: "PR #3「調査」の片付け", body: "片付けました" } });
  assert.deepEqual(notifyFake.notified.map((n) => n.kind), ["pr_cleanup"]);
  assert.deepEqual(notifyFake.pushed.map((p) => p.body), ["片付けました"]);
});

test("通知: CI の失敗はこの Mac だけ（CI の画面は端末に開いていないので、プッシュには送らない）", async () => {
  const { bus, project, notifyFake, store } = withChat();
  const pixel = store.devices.create("Pixel", "z".repeat(40));
  store.devices.setPush(pixel.id, { kind: "expo", token: "ExponentPushToken[q]" });
  bus.publish({ type: "ci_failed", failure: { project_id: project.id, run_id: 2, workflow: "w", number: 1, branch: "b", title: "t", url: "u" } });
  assert.deepEqual(notifyFake.notified.map((n) => n.kind), ["ci_failed"]);
  assert.deepEqual(notifyFake.pushed, []);
});

test("通知: 設定で Mac の通知を切ったら出さない。プッシュの宛先のある端末には、会話の中身を載せない短い文と本体の ID で送る", async () => {
  const { call, finish, store, notifyFake } = withChat();
  const pixel = store.devices.create("Pixel", "x".repeat(40));
  store.devices.setPush(pixel.id, { kind: "expo", token: "ExponentPushToken[a]" });
  store.devices.create("宛先なし", "y".repeat(40));
  await call("PUT", "/api/settings", { desktop_notifications: false });
  finish("failed");
  assert.deepEqual(notifyFake.notified, []);
  assert.deepEqual(notifyFake.pushed, [{ push: { kind: "expo", token: "ExponentPushToken[a]" }, title: "調査", body: "失敗しました", host_id: store.databaseId }]);
});

test("通知: Expo が「宛先がもう使えない」と答えたら、その端末のプッシュの宛先を外す（次からは送らない）", async () => {
  const { finish, store, notifyFake } = withChat();
  const pixel = store.devices.create("Pixel", "x".repeat(40));
  store.devices.setPush(pixel.id, { kind: "expo", token: "ExponentPushToken[gone]" });
  notifyFake.result = "gone";
  finish("completed");
  await until(() => store.devices.push(pixel.id) === null);
  assert.equal(store.devices.get(pixel.id)!.has_push, false);
});

test("見ているものの知らせ: 形が違えば 400", async () => {
  const { call } = setup({ features: ["notifications", "chat", "devices", "settings", "worktrees", "userView"] });
  assert.equal((await call("PUT", "/api/viewing", { chat_id: "1", ci_project_id: null })).status, 400);
  assert.equal((await call("PUT", "/api/viewing", {})).status, 400);
});

/** 1 回の作業の notify_user を呼ぶ形（作業ごとに組を開く。失敗は理由の文で投げる） */
function notifyIn(group: ReturnType<typeof notifyToolGroup>, chatId: number) {
  const servers = new AiToolRegistry([group]).serversFor(testTurn({ chatId }));
  return (message: string) => callTool(servers, "notify_user", { message });
}

test("AI からの知らせ（notify_user）: 見ていなければ Mac の通知に本文を出し、スマホのプッシュには本文を載せない。流れに記録を残し、1 回の作業で 3 回まで", async () => {
  const ctx = withChat();
  const { chat, bus, store, notifyFake, api } = ctx;
  const token = "e".repeat(40);
  const pixel = store.devices.create("Pixel", token);
  store.devices.setPush(pixel.id, { kind: "expo", token: "ExponentPushToken[q]" });
  const group = notifyToolGroup({ store: () => store, publish: (e) => bus.publish(e) });
  const notify = notifyIn(group, chat.id);
  assert.match(await notify("  移行の 1 つ目のステップが済みました  "), /あと 2 回/);
  assert.deepEqual(
    notifyFake.notified.map((n) => [n.kind, n.title, n.body]),
    [["ai_notice", "AI からの知らせ: 調査", "p ・ 移行の 1 つ目のステップが済みました"]],
  );
  await until(() => notifyFake.pushed.length === 1);
  assert.deepEqual([notifyFake.pushed[0].title, notifyFake.pushed[0].body], ["調査", "AI からの知らせ"]);
  assert.deepEqual(await noticesOf(ctx, chat.id), ["AI からの知らせ: 移行の 1 つ目のステップが済みました"]);
  // この Mac でそのチャットを見ていれば、Mac の通知は出さない
  assert.equal((await api("PUT /api/viewing", { body: { chat_id: chat.id, ci_project_id: null } })).status, 204);
  await notify("2 回目");
  assert.equal(notifyFake.notified.length, 1);
  await notify("3 回目");
  await assert.rejects(notify("4 回目"), /3 回まで/);
  await assert.rejects(notify("あ".repeat(121)), /120 文字まで/);
  await assert.rejects(notify("  "), /空です/);
  // 次の作業（組を開き直したツール）ではまた送れる
  assert.match(await notifyIn(group, chat.id)("次の作業"), /あと 2 回/);
});

test("AI からの知らせ（notify_user）: 組み立てが通知の組を集め、チャットの実行に kickoff_chat のツールとして渡す", async () => {
  const ctx = setup({ features: ["notifications", "chat", "devices", "settings", "worktrees", "userView"] });
  const tools = watchTools(ctx, ctx.mcpTools);
  const id: number = (await ctx.api("POST /api/projects/:projectId/chats", { params: { projectId: ctx.project.id }, body: { text: "調べて" } })).body.id;
  await until(async () => (await chatOf(ctx, id)).status === "completed");
  const names = tools.names();
  assert.ok(names.includes("notify_user"));
  // 並びは使い方の順（ワークツリーの片付けの次・画面を見るの前）
  assert.deepEqual(names.slice(names.indexOf("finish_worktree"), names.indexOf("finish_worktree") + 3), ["finish_worktree", "notify_user", "get_user_view"]);
});

test("メニューバーの設定: 初めは全部の数を出して状態ごと。決めた値だけを受ける", async () => {
  const { call } = setup({ features: ["notifications", "settings"] });
  const initial = (await call("GET", "/api/settings")).body;
  assert.deepEqual([initial.menubar_counts, initial.menubar_order], [["running", "needs_input", "unread"], "status"]);
  // 前の既定の並び（作業中・未読・回答待ち）で保存した値も、そのまま受ける
  assert.equal((await call("PUT", "/api/settings", { menubar_counts: ["running", "unread", "needs_input"] })).status, 200);
  const put = await call("PUT", "/api/settings", { menubar_counts: [], menubar_order: "project" });
  assert.deepEqual([put.body.menubar_counts, put.body.menubar_order], [[], "project"]);
  // 失敗は隅に出さないので、数も選べない
  for (const body of [{ menubar_counts: ["read"] }, { menubar_counts: ["failed"] }, { menubar_counts: ["unread", "unread"] }, { menubar_order: "name" }]) assert.equal((await call("PUT", "/api/settings", body)).status, 400);
  const after = (await call("GET", "/api/settings")).body;
  assert.deepEqual([after.menubar_counts, after.menubar_order], [[], "project"]);
});
