// 機能をまたぐ筋書き: 作業場所の片付け中の印（chat）× そのワークツリーを使い始める入口・チャットに触る操作・AI の予約。
// 片付ける側（印）と使い始める側（登録）は、どちらかが必ず先になり、あとから来たほうが断られる
import assert from "node:assert/strict";
import { setImmediate as nextTurn } from "node:timers/promises";
import { test } from "vitest";
import { WORKPLACE_HELD_NOTE } from "@shared/foundation/workplaceHold";
import { setup, until } from "@/app/core/testing/testServer";
import { chatOf, eventsOf, isBusy, liveOf, noticesOf, sendAndWait } from "@/features/chat/core/testing";
import { allowCarry, busyTurn, mainChat } from "@/features/workplaceMove/core/testing";
import { gitRepo } from "@/foundation/core/testing/gitRepo";
import { tempDir } from "@/foundation/core/testing/tempDir";

type Ctx = ReturnType<typeof setup>;

/** Git のプロジェクトと、ワークツリーで動かして終わったチャット（サブエージェント a1 を 1 つ動かした） */
async function worktreeChat(ctx: Ctx, branch = "feat/held") {
  gitRepo({ dir: ctx.project.repo_path, files: { "a.txt": "a\n" } });
  ctx.provider.emits = [
    { type: "tool_use", id: "tu1", name: "Agent", input: { description: "調査", prompt: "調べて", subagent_type: "Explore" } },
    { type: "subagent", task_id: "a1", tool_use_id: "tu1", description: "調査", status: "completed", summary: "3 件" },
    { type: "tool_result", tool_use_id: "tu1", content: "3 件", is_error: false },
  ];
  const chatId = await sendAndWait(ctx, { projectId: ctx.project.id, text: "並行で", body: { new_worktree_branch: branch } });
  ctx.provider.emits = [];
  return { chatId, wt: (await chatOf(ctx, chatId)).worktree_path! };
}

const lastResult = async (ctx: Ctx, chatId: number) => (await eventsOf(ctx, chatId)).findLast((e) => e.type === "result")!.id;
const usersOf = (ctx: Ctx, wt: string) => ctx.store.chats.inWorktree(ctx.project.id, wt).length;

/** ワークツリーを使い始める入口（どれも、できたチャットか移したチャットがそのフォルダで動く） */
const ENTRANCES: Record<string, (ctx: Ctx, at: { chatId: number; wt: string; other: number }) => Promise<{ status: number; body: unknown }>> = {
  新しいチャット: (ctx, { wt }) => ctx.api("POST /api/projects/:projectId/chats", { params: { projectId: ctx.project.id }, body: { text: "ここで", worktree_path: wt } }),
  子チャット: (ctx, { chatId }) => ctx.api("POST /api/chats/:chatId/children", { params: { chatId }, body: { text: "寄り道", inherit: false } }),
  サブエージェントから開く子チャット: (ctx, { chatId }) => ctx.api("POST /api/chats/:chatId/subagents/:agentId/children", { params: { chatId, agentId: "a1" }, body: { text: "どうだった？" } }),
  分岐: async (ctx, { chatId }) => ctx.api("POST /api/chats/:chatId/fork", { params: { chatId }, body: { event_id: await lastResult(ctx, chatId) } }),
  作業場所の移し: (ctx, { other, wt }) => ctx.api("POST /api/chats/:chatId/workplace", { params: { chatId: other }, body: { worktree_path: wt } }),
  "AI で整える": (ctx, { wt }) => ctx.api("POST /api/projects/:projectId/git/worktrees/env-setup", { params: { projectId: ctx.project.id }, body: { path: wt } }),
};

for (const [name, enter] of Object.entries(ENTRANCES)) {
  test(`片付け中のワークツリーは使い始められない（${name}）。印が外れたら始められる`, async () => {
    const ctx = setup();
    const { chatId, wt } = await worktreeChat(ctx);
    const other = await sendAndWait(ctx, { projectId: ctx.project.id, text: "本体で" });
    const before = usersOf(ctx, wt);
    const hold = ctx.runner.holdWorkplace({ roots: [wt], chatIds: [] });
    const refused = await enter(ctx, { chatId, wt, other });
    assert.equal(refused.status, 409);
    assert.ok(JSON.stringify(refused.body).includes(WORKPLACE_HELD_NOTE));
    assert.equal(usersOf(ctx, wt), before);
    hold.release();
    const entered = await enter(ctx, { chatId, wt, other });
    assert.ok(entered.status < 300, JSON.stringify(entered.body));
    assert.equal(usersOf(ctx, wt), before + 1);
    await until(() => ctx.runner.stats().running === 0);
  });

  test(`使い始めている途中のワークツリーには、チャットができるまで印を付けられない（${name}）`, async () => {
    const ctx = setup();
    const { chatId, wt } = await worktreeChat(ctx);
    const other = await sendAndWait(ctx, { projectId: ctx.project.id, text: "本体で" });
    const before = usersOf(ctx, wt);
    let finished = false;
    const entering = enter(ctx, { chatId, wt, other }).finally(() => (finished = true));
    // 待ちのたびに印を付けてみる。一度断られたら（使い始めた）、チャットの行ができるまでは断られ続ける
    let started = false;
    let slipped = false;
    let tries = 0;
    while (!finished) {
      let held = false;
      try {
        ctx.runner.holdWorkplace({ roots: [wt], chatIds: [] }).release();
        held = true;
      } catch {
        started = true;
      }
      if (held && started && usersOf(ctx, wt) === before) slipped = true;
      // 速い入口は入出力の順番が回る前に済むので、細かい待ちの間も探る（ときどき入出力へ順番を渡す）
      if (++tries % 50 === 0) await nextTurn();
      else await Promise.resolve();
    }
    assert.ok((await entering).status < 300);
    assert.deepEqual({ started, slipped, users: usersOf(ctx, wt) }, { started: true, slipped: false, users: before + 1 });
    await until(() => ctx.runner.stats().running === 0);
  });
}

test("片付け中のチャットには、アーカイブ・削除・送信・親から外す・作業場所の移しができない（名前の変更はできる）", async () => {
  const ctx = setup();
  const { api } = ctx;
  const { chatId, wt } = await worktreeChat(ctx);
  const child = await sendAndWait(ctx, { projectId: ctx.project.id, text: "子", parentChatId: chatId });
  const hold = ctx.runner.holdWorkplace({ roots: [wt], chatIds: [chatId, child] });
  const params = { chatId };
  const refused = [
    await api("PATCH /api/chats/:chatId", { params, body: { archived: true } }),
    await api("DELETE /api/chats/:chatId", { params }),
    await api("POST /api/chats/:chatId/messages", { params, body: { text: "続き" } }),
    await api("POST /api/chats/:chatId/detach", { params: { chatId: child }, body: { parent_chat_id: null } }),
    await api("POST /api/chats/:chatId/workplace", { params, body: { worktree_path: null } }),
  ];
  for (const res of refused) {
    assert.equal(res.status, 409);
    assert.ok(JSON.stringify(res.body).includes(WORKPLACE_HELD_NOTE), JSON.stringify(res.body));
  }
  assert.equal((await api("PATCH /api/chats/:chatId", { params, body: { title: "名前" } })).status, 200);
  hold.release();
  assert.equal((await api("PATCH /api/chats/:chatId", { params, body: { archived: true } })).status, 200);
});

test("チャットをまとめて移す操作は、1 つでも片付け中なら、何も変えずに断る（プロジェクトのフォルダの変更・親子のチャットの別プロジェクトへの移し）", async () => {
  const ctx = setup();
  const { api, project } = ctx;
  const { chatId } = await worktreeChat(ctx);
  const child = await sendAndWait(ctx, { projectId: project.id, text: "子", parentChatId: chatId });
  const params = { projectId: project.id };
  const target = (await api("POST /api/projects/import", { body: { path: tempDir(), name: "移す先", init_git: true } })).body as { id: number };
  const placesOf = async () => Promise.all([chatId, child].map(async (id) => [(await chatOf(ctx, id)).project_id, (await chatOf(ctx, id)).worktree_path]));
  const before = await placesOf();
  // 印は子だけ（親や先頭のチャットから移し始めて、途中で止まらないことを見る）
  const hold = ctx.runner.holdWorkplace({ roots: [], chatIds: [child] });
  const refused = [
    await api("POST /api/chats/:chatId/move", { params: { chatId }, body: { project_id: target.id } }),
    await api("PUT /api/projects/:projectId/repo-path", { params, body: { path: tempDir(), init_git: true } }),
  ];
  assert.deepEqual(refused.map((r) => r.status), [409, 409], JSON.stringify(refused.map((r) => r.body)));
  assert.deepEqual(await placesOf(), before);
  assert.equal(ctx.store.projects.get(project.id)?.repo_path, project.repo_path);
  hold.release();
  assert.equal((await api("POST /api/chats/:chatId/move", { params: { chatId }, body: { project_id: target.id } })).status, 200);
  assert.deepEqual(await placesOf(), [[target.id, null], [target.id, null]]);
});

test("AI が予約したアーカイブは、一緒に扱うチャットが片付け中なら消えずに待ち、終わったら行う", async () => {
  const ctx = setup();
  const { chatId, wt } = await worktreeChat(ctx);
  const child = await sendAndWait(ctx, { projectId: ctx.project.id, text: "子", parentChatId: chatId });
  const release = ctx.provider.hold();
  await ctx.api("POST /api/chats/:chatId/messages", { params: { chatId }, body: { text: "終わったらしまって" } });
  await until(() => isBusy(ctx, chatId));
  assert.match(ctx.chatRemover.fromChat(chatId, "archive", chatId), /予約しました/);
  const hold = ctx.runner.holdWorkplace({ roots: [wt], chatIds: [child] });
  release();
  await until(async () => !(await isBusy(ctx, chatId)));
  await nextTurn();
  assert.equal((await chatOf(ctx, chatId)).archived_at, null);
  assert.ok(ctx.runner.hasTurnEnd(chatId, "archive_chat"));
  hold.release();
  await until(async () => (await chatOf(ctx, chatId)).archived_at !== null);
  assert.ok(!(await noticesOf(ctx, chatId)).some((text) => text.includes("できませんでした")));
});

test("AI が予約した作業場所の移動は、移す先が片付け中なら消えずに待ち、終わったら移る", async () => {
  const ctx = setup();
  const chatId = await mainChat(ctx);
  const list = (await ctx.api("POST /api/projects/:projectId/git/worktrees", { params: { projectId: ctx.project.id }, body: { branch: "feat/next" } })).body as { path: string; main: boolean }[];
  const wt = list.find((w) => !w.main)!.path;
  const { tools, release } = await busyTurn(ctx, chatId);
  await tools.move({ to: "worktree", worktree: "feat/next" }, allowCarry);
  assert.ok(ctx.runner.hasTurnEnd(chatId, "move_workplace"));
  const hold = ctx.runner.holdWorkplace({ roots: [wt], chatIds: [] });
  release();
  await until(() => ctx.runner.live(chatId).phase === "settling");
  await nextTurn();
  assert.equal((await chatOf(ctx, chatId)).worktree_path, null);
  hold.release();
  await until(async () => (await chatOf(ctx, chatId)).worktree_path === wt && !(await isBusy(ctx, chatId)));
  assert.ok(!(await noticesOf(ctx, chatId)).some((text) => text.includes("できませんでした")));
});

test("片付け中のワークツリーのチャットは、ゴミ箱から戻せない（チャット・ノート・プロジェクトのどれから戻しても、何も動かさずに断る）。印が外れたら戻せる", async () => {
  const ctx = setup();
  const { api, project } = ctx;
  const { chatId, wt } = await worktreeChat(ctx);
  const params = { projectId: project.id };
  await api("POST /api/projects/:projectId/notes", { params, body: { path: "戻す.md", content: "# 戻す\n" } });
  const noteChat = (await api("POST /api/projects/:projectId/note/chat", { params, body: { path: "戻す.md", text: "ノートで" } })).body.id;
  await until(async () => !(await isBusy(ctx, noteChat)));
  assert.equal((await api("POST /api/chats/:chatId/workplace", { params: { chatId: noteChat }, body: { worktree_path: wt } })).status, 200);
  assert.equal(usersOf(ctx, wt), 2);
  const refusedThenRestored = async (itemId: string) => {
    const left = usersOf(ctx, wt);
    assert.ok(left < 2);
    const hold = ctx.runner.holdWorkplace({ roots: [wt], chatIds: [] });
    const refused = await api("POST /api/trash/:itemId/restore", { params: { itemId }, body: {} });
    assert.deepEqual([refused.status, JSON.stringify(refused.body).includes(WORKPLACE_HELD_NOTE)], [409, true], JSON.stringify(refused.body));
    assert.equal(usersOf(ctx, wt), left);
    hold.release();
    const restored = await api("POST /api/trash/:itemId/restore", { params: { itemId }, body: {} });
    assert.equal(restored.status, 200, JSON.stringify(restored.body));
    assert.equal(usersOf(ctx, wt), 2);
  };
  await refusedThenRestored((await api("DELETE /api/chats/:chatId", { params: { chatId } })).body.trash_id);
  await refusedThenRestored((await api("DELETE /api/projects/:projectId/note", { params, query: { path: "戻す.md" } })).body.trash_id);
  await refusedThenRestored((await api("DELETE /api/projects/:projectId", { params })).body.trash_id);
});

test("「書けたら渡す」のまとめは、親が片付け中でも消えずに親の送信待ちに留まり、終わったら送る。人が渡すのは断る", async () => {
  const ctx = setup();
  const { api } = ctx;
  const { chatId } = await worktreeChat(ctx);
  const child = await sendAndWait(ctx, { projectId: ctx.project.id, text: "子", parentChatId: chatId });
  const hold = ctx.runner.holdWorkplace({ roots: [], chatIds: [chatId] });
  ctx.provider.emits = [{ type: "text", text: "まとめ" }];
  await api("POST /api/chats/:chatId/messages", { params: { chatId: child }, body: { text: "依頼文を書いて", handoff_request: true, handoff_auto: "send" } });
  await until(async () => (await liveOf(ctx, chatId)).queue.messages.at(-1)?.text === "まとめ");
  assert.equal(await isBusy(ctx, chatId), false);
  const byHand = await api("POST /api/chats/:chatId/handoff", { params: { chatId: child }, body: { via: "send", turn_event_id: await lastResult(ctx, child) } });
  assert.equal(byHand.status, 409);
  hold.release();
  await until(async () => (await eventsOf(ctx, chatId)).some((e) => e.type === "user" && e.data.text === "まとめ"));
  await until(() => ctx.runner.stats().running === 0);
});
