// 機能をまたぐ筋書き: AI の作業場所の移動の予約（workplaceMove）× ワークツリーの片付けの予約（worktrees）× 作業の終わりにすること・送信待ち（chat）。
// 両方を予約したら先に片付け、本体へなら移すのは片付けで済み、続きは送るが送信待ちは止めたまま。片付けを予約した場所では、新しいチャットを始めさせない
import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "vitest";
import { errorOf, setup, until } from "@/app/core/testing/testServer";
import { chatOf, isBusy, liveOf } from "@/features/chat/core/testing";
import { allowCarry as allow, busyTurn, continuations, mainChat } from "@/features/workplaceMove/core/testing";

test("片付けの予約と重なれば先に片付ける。本体へなら移すのは片付けで済み、続きは送るが送信待ちは止めたまま（G4・J3）", async () => {
  const ctx = setup();
  const { api, worktreeFinisher, provider } = ctx;
  const chatId = await mainChat(ctx);
  const wt = ((await api("POST /api/projects/:projectId/git/worktrees", { params: { projectId: ctx.project.id }, body: { branch: "feat/done" } })).body as { path: string; main: boolean }[]).find((w) => !w.main)!.path;
  await api("POST /api/chats/:chatId/workplace", { params: { chatId: chatId }, body: { worktree_path: wt } });
  const { tools, release } = await busyTurn(ctx, chatId);
  assert.match(await worktreeFinisher.finishFromChat(chatId, undefined), /予約しました/);
  // 片付けを予約したワークツリーからは変更を持っていけない（取り消す API はないので、持っていかずに移すよう案内する。6 章 B4）
  await assert.rejects(tools.move({ to: "new_worktree", branch: "feat/next", carry: true }, allow), /片付けの予約は取り消せません）。持っていかずに移してください/);
  assert.match(await tools.move({ to: "main", continuation: "本体で続ける" }, allow), /先に片付けます/);
  await api("POST /api/chats/:chatId/messages", { params: { chatId: chatId }, body: { text: "あとの指示", when: "later" } });
  release();
  await until(async () => !(await isBusy(ctx, chatId)) && (await continuations(ctx, chatId)).length === 1 && (await chatOf(ctx, chatId)).status === "completed");
  assert.equal((await chatOf(ctx, chatId)).worktree_path, null);
  assert.equal(fs.existsSync(wt), false);
  assert.ok(provider.prompts.includes("本体で続ける"));
  assert.ok(!provider.prompts.includes("あとの指示"));
  assert.equal((await liveOf(ctx, chatId)).queue.paused, true);
});

test("片付けを予約したワークツリーでは、新しいチャットを始められない（タスクの［実行する］も。始めると、その作業の変更ごと片付けられるため）。ほかの場所では始められる", async () => {
  const ctx = setup();
  const { api, worktreeFinisher, provider } = ctx;
  const params = { projectId: ctx.project.id };
  const chatId = await mainChat(ctx);
  const wt = ((await api("POST /api/projects/:projectId/git/worktrees", { params, body: { branch: "feat/done" } })).body as { path: string; main: boolean }[]).find((w) => !w.main)!.path;
  await api("POST /api/chats/:chatId/workplace", { params: { chatId }, body: { worktree_path: wt } });
  const task = { params: { ...params, number: 1 } };
  await api("POST /api/projects/:projectId/tasks", { params, body: { name: "続き" } });
  assert.equal((await api("PATCH /api/projects/:projectId/tasks/:number", { ...task, body: { state: "impl_waiting", via: "menu" } })).status, 200);
  const { release } = await busyTurn(ctx, chatId);
  assert.match(await worktreeFinisher.finishFromChat(chatId, undefined), /予約しました/);

  const sent = provider.prompts.length;
  for (const res of [
    await api("POST /api/projects/:projectId/chats", { params, body: { text: "続きを作って", worktree_path: wt } }),
    await api("POST /api/projects/:projectId/tasks/:number/new-chat", { ...task, body: { text: "実行して", kind: "execute", worktree_path: wt } }),
  ]) {
    assert.deepEqual([res.status, errorOf(res)], [409, "このワークツリーは片付けを予約しているので、新しいチャットを始められません（ほかの作業場所を選んでください）"]);
  }
  assert.equal(provider.prompts.length, sent);
  assert.equal((await api("GET /api/projects/:projectId/tasks/:number", task)).body.task.state, "impl_waiting");
  assert.equal((await api("POST /api/projects/:projectId/chats", { params, body: { text: "本体で" } })).status, 201);

  release();
  await until(() => !fs.existsSync(wt));
});
