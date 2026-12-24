// ほかのプロジェクトへ子チャットごと移す関数（moveToProject）: 全員が移るか、1 件も移らないか・移している間は全員を作業中に数える・移せない先の断り方
import assert from "node:assert/strict";
import { test } from "vitest";
import { setup, until } from "@/app/core/testing/testServer";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { closedProject, movesAndSends, sendMidway, setupMove, whileCopying } from "@/features/workplaceMove/core/testing";
import { sendAndWait, untilIdle } from "@/features/chat/core/testing";

/** 親子のチャットと移す先と、それぞれのいまのプロジェクト・セッション・記録の数 */
async function setupFamily() {
  const ctx = await setupMove();
  const { store, chatId, childId } = ctx;
  const look = (ids: readonly number[] = [chatId, childId]) => ids.map((id) => [store.chats.get(id)?.project_id, store.chats.get(id)?.session_id, store.events.list(id).length]);
  return { ...ctx, look };
}

test("子チャットごと移すときは、全員の会話を写し終えるまで 1 件も変えない（途中で Kickoff が止まっても、先に移した子だけが移った形で残らない）。写した会話は、移す前から片付けが拾えるように覚える", async () => {
  const { store, provider, project, other, look, move } = await setupFamily();
  const before = look();
  assert.deepEqual(before.map(([projectId]) => projectId), [project.id, project.id]);
  const during: unknown[] = [];
  provider.onCopy = () => void during.push([look(), store.agentSessions.has("moved-1")]);
  assert.equal((await move({ project_id: other.id })).status, 200);
  assert.deepEqual(during, [[before, false], [before, true]]);
  assert.deepEqual(look().map((row) => row.slice(0, 2)), [[other.id, "moved-1"], [other.id, "moved-2"]]);
});

test("会話を写す間に、移す先がしまわれた・子チャットが増えたら、1 件も移さずに断る。増えた子チャットは、もう一度頼めば一緒に移る", async () => {
  const ctx = await setupFamily();
  const { store, bus, project, other, chatId, childId, look, move } = ctx;
  const told: number[] = [];
  bus.subscribe((e) => void (e.type === "chat" && e.chat.project_id === other.id && told.push(e.chat.id)));
  const before = look();
  const refusedWhen = async (interrupt: () => unknown) => {
    whileCopying(ctx, interrupt);
    const refused = await move({ project_id: other.id });
    assert.deepEqual([refused.status, look(), told], [409, before, []]);
    return refused.body.error ?? "";
  };
  assert.match(await refusedWhen(() => store.projects.update(other.id, { archived_at: new Date().toISOString() })), /アーカイブしたプロジェクト「o」へは、チャットを移せません/);
  store.projects.update(other.id, { archived_at: null });
  const late: number[] = [];
  const addChild = () => late.push(store.chats.create({ project_id: project.id, provider: "claude", title: "あとから", status: "completed", parent_chat_id: childId }).id);
  assert.match(await refusedWhen(addChild), /移している間に子チャットが増えたので、移しませんでした/);
  assert.equal((await move({ project_id: other.id })).status, 200);
  assert.deepEqual([chatId, childId, ...late].map((id) => store.chats.get(id)?.project_id), [other.id, other.id, other.id]);
});

test("一緒に書くものが書けなければ、1 件も移さず、移ったとも知らせない（次に送ると、元のプロジェクトで元の会話を続ける）", async () => {
  const ctx = await setupFamily();
  const { store, bus, provider, project, other, chatId, childId, look, workplaceMover } = ctx;
  const before = look();
  const told: string[] = [];
  const stop = bus.subscribe((e) => void told.push(e.type));
  const failing = workplaceMover.moveToProject([chatId, childId], other.id, {
    along: () => {
      assert.deepEqual([chatId, childId].map((id) => store.chats.get(id)?.project_id), [other.id, other.id]);
      throw new Error("書けない");
    },
  });
  await assert.rejects(failing, /書けない/);
  assert.deepEqual([look(), told.filter((type) => type === "chat" || type === "chat_event")], [before, []]);
  stop();
  await ctx.api("POST /api/chats/:chatId/messages", { params: { chatId }, body: { text: "続けて" } });
  await untilIdle(ctx, chatId);
  assert.deepEqual([provider.lastCwd, provider.resumes.at(-1)], [project.repo_path, before[0][1]]);
});

test("移せない先（アーカイブした・ない）は、何も変えないうちに断る（会話・作業場所・区切りを変えず、止まったあとの再開の待ちも消さない）", async () => {
  const ctx = setup({ features: ["workplaceMove", "settings"] });
  const { api, store, project, workplaceMover, runner, provider, network } = ctx;
  const closed = closedProject(ctx, "しまった");
  // 通信が切れて止まり、つながったら自動で再開するのを待っているチャット
  network.online = false;
  provider.networkFailures = 1;
  const chatId = (await api("POST /api/projects/:projectId/chats", { params: { projectId: project.id }, body: { text: "話す" } })).body.id;
  await until(() => runner.live(chatId).reconnect !== null);
  const before = store.chats.get(chatId);
  const events = store.events.list(chatId).length;
  await assert.rejects(workplaceMover.moveToProject([chatId], closed.id), /アーカイブしたプロジェクト「しまった」へは、チャットを移せません/);
  await assert.rejects(workplaceMover.moveToProject([chatId], 9999), /移す先のプロジェクトが見つかりません/);
  const after = store.chats.get(chatId);
  assert.deepEqual(
    [after?.project_id, after?.session_id, after?.worktree_path, after?.failure_handling],
    [project.id, before?.session_id, before?.worktree_path, "awaiting_resume"],
  );
  assert.equal(store.events.list(chatId).length, events);
  assert.notEqual(runner.live(chatId).reconnect, null);
});

test("止まったあとの再開を待っているチャットを移したら、待つのをやめ、失敗と見せる（「再開を待っている」のまま残すと、もう再開しないのに失敗と分からない）", async () => {
  const ctx = setup({ features: ["workplaceMove", "settings"] });
  const { api, store, project, workplaceMover, runner, provider, network } = ctx;
  const other = store.projects.create({ name: "o", repo_path: tempDir(), provider: "claude" });
  network.online = false;
  const waiting = async (text: string) => {
    provider.networkFailures = 1;
    const { id } = (await api("POST /api/projects/:projectId/chats", { params: { projectId: project.id }, body: { text } })).body;
    await until(() => runner.live(id).reconnect !== null);
    assert.equal(store.chats.get(id)?.failure_handling, "awaiting_resume");
    return id;
  };
  const look = (id: number) => [store.chats.get(id)?.project_id, store.chats.get(id)?.status, store.chats.get(id)?.failure_handling, runner.live(id).reconnect];
  // ほかのプロジェクトへ子孫ごと移すときと、プロジェクトの中で 1 件を移すとき
  const [family, single] = [await waiting("まとめて"), await waiting("1 件")];
  await api("POST /api/chats/:chatId/move", { params: { chatId: family }, body: { project_id: other.id } });
  await workplaceMover.move(single, { worktreePath: tempDir(), reason: "user" });
  assert.deepEqual([look(family), look(single)], [[other.id, "failed", null, null], [project.id, "failed", null, null]]);
});

test("子チャットごと移している途中に、チャットへ送った指示は、作業を始めさせずに預かり、全員を移し終えてから移した先で送る", async () => {
  const ctx = setup({ features: ["workplaceMove", "childChats"] });
  const { api, provider, store, project } = ctx;
  const other = store.projects.create({ name: "o", repo_path: tempDir(), provider: "claude" });
  const parentId = await sendAndWait(ctx, { projectId: project.id, text: "親" });
  const ids = [parentId, await sendAndWait(ctx, { projectId: project.id, parentChatId: parentId, text: "子 1" }), await sendAndWait(ctx, { projectId: project.id, parentChatId: parentId, text: "子 2" })];
  sendMidway(ctx, [parentId, ids[2]]);
  const moved = await api("POST /api/chats/:chatId/move", { params: { chatId: parentId }, body: { project_id: other.id } });
  assert.deepEqual([moved.status, moved.body.id, moved.body.project_id], [200, parentId, other.id]);
  await until(() => provider.prompts.filter((p) => p === "途中で送った").length === 2);
  for (const id of ids) await untilIdle(ctx, id);
  assert.deepEqual(await Promise.all(ids.map((id) => movesAndSends(ctx, id))), [["親", "（移した）", "途中で送った"], ["子 1", "（移した）"], ["子 2", "（移した）", "途中で送った"]]);
  assert.equal(provider.lastCwd, other.repo_path);
});

test("先にゴミ箱に入れた子・孫は、元のプロジェクトのゴミ箱に残って親から外れる（親の流れに「戻す」も出ない）。移した先をプロジェクトごと完全に消しても、元のプロジェクトの親のないチャットとして戻せる", async () => {
  const { api, store, project } = setup({ features: ["workplaceMove", "childChats", "trash", "projects"] });
  const other = store.projects.create({ name: "o", repo_path: tempDir(), provider: "claude" });
  const make = (title: string, parent: number | null) => store.chats.create({ project_id: project.id, provider: "claude", title, status: "completed", parent_chat_id: parent }).id;
  const parent = make("親", null);
  const kept = make("残した子", parent);
  const gone = [make("消した子", parent), make("消した孫", kept)];
  const items = await Promise.all(gone.map(async (chatId) => (await api("DELETE /api/chats/:chatId", { params: { chatId } })).body.trash_id));
  const goneBelow = () => Promise.all([parent, kept].map(async (chatId) => (await api("GET /api/chats/:chatId/child-cards", { params: { chatId } })).body.trashed.map((c) => c.chat_id)));
  assert.deepEqual(await goneBelow(), [[gone[0]], [gone[1]]]);

  assert.equal((await api("POST /api/chats/:chatId/move", { params: { chatId: parent }, body: { project_id: other.id } })).status, 200);
  assert.deepEqual(await goneBelow(), [[], []]);
  // 消していない子は、一緒に移って親の子のまま
  assert.deepEqual([store.chats.get(kept)?.project_id, store.chats.get(kept)?.parent_chat_id], [other.id, parent]);
  const { trash_id } = (await api("DELETE /api/projects/:projectId", { params: { projectId: other.id } })).body;
  assert.equal((await api("DELETE /api/trash/:itemId", { params: { itemId: trash_id } })).status, 200);
  assert.deepEqual([store.projects.get(other.id), store.projects.trashed().length], [undefined, 0]);

  for (const itemId of items) assert.equal((await api("POST /api/trash/:itemId/restore", { params: { itemId }, body: {} })).status, 200);
  assert.deepEqual(gone.map((id) => [store.chats.get(id)?.project_id, store.chats.get(id)?.parent_chat_id]), [[project.id, null], [project.id, null]]);
});

test("子孫ごとほかのプロジェクトへ移すと、付け替えたワークフローの行を、全員分を書き終えたあとに届け直す（続きから再開できるかを、画面が行のセッションで見るため）", async () => {
  const { store, bus, other, chatId, childId, move } = await setupMove();
  const ids = [chatId, childId];
  for (const id of ids) {
    const row = { task_id: `w${id}`, tool_use_id: null, name: "調査", run_id: "wf_a", script: null, status: "cut" as const, phase: null, agents: [], duration_ms: 0 };
    store.events.add(id, { type: "workflow", ...row, session_id: store.chats.get(id)!.session_id! });
  }
  const told: unknown[] = [];
  bus.subscribe((e) => {
    if (e.type !== "chat_event" || e.event.type !== "workflow") return;
    told.push([e.project_id, e.event.data.task_id, e.event.data.session_id === store.chats.get(e.event.chat_id)?.session_id, ids.map((id) => store.chats.get(id)?.project_id)]);
  });
  await move({ project_id: other.id });
  assert.deepEqual(told, ids.map((id) => [other.id, `w${id}`, true, [other.id, other.id]]));
});
