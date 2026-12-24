// AI がほかのプロジェクト（共通を含む）へ移す予約: move_workplace の project。作業が最後まで終わったら、画面の「プロジェクトを変更」と同じく
// 子チャットも一緒に移った先の本体（共通なら作業フォルダ）へ移す。共通のチャットから利用者のプロジェクトへは、設定「共通のチャットがほかのプロジェクトに書くとき」に従って聞く
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import type { ProjectMoveBody } from "@shared/workplaceMove/types";
import { setup, until } from "@/app/core/testing/testServer";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { busyTurn, continuations, duringMove, mainChat } from "@/features/workplaceMove/core/testing";
import { chatOf, eventsOf, sendAndWait, untilIdle } from "@/features/chat/core/testing";

/** 共通のプロジェクト（作業フォルダはプロジェクトの外） */
function commonOf(ctx: ReturnType<typeof setup>) {
  const work = path.join(path.dirname(ctx.project.repo_path), `${path.basename(ctx.project.repo_path)}-common-work`);
  fs.mkdirSync(work, { recursive: true });
  return ctx.store.projects.create({ name: "共通", repo_path: work, provider: "claude", kind: "common" });
}

/** アーカイブしたプロジェクト（チャットを移せない先） */
function closedProject(ctx: ReturnType<typeof setup>, name: string) {
  const closed = ctx.store.projects.create({ name, repo_path: tempDir(), provider: "claude" });
  ctx.store.projects.update(closed.id, { archived_at: new Date().toISOString() });
  return closed;
}

/** 子孫を順に移し始めたところで 1 回だけ、まだ順の来ていないチャット ids へ「いま」を送る */
function sendMidway({ api, provider }: ReturnType<typeof setup>, ids: readonly number[]) {
  provider.onCopy = async () => {
    provider.onCopy = null;
    for (const chatId of ids) await api("POST /api/chats/:chatId/messages", { params: { chatId }, body: { text: "途中で送った", when: "now" } });
  };
}

/** 会話の中の、移した区切りと自分の発言を順に */
const movesAndSends = async (ctx: ReturnType<typeof setup>, chatId: number) =>
  (await eventsOf(ctx, chatId)).flatMap((e) => (e.type === "workplace_moved" ? ["（移した）"] : e.type === "user" ? [e.data.text] : []));

/** 聞かれた数を数えて、決めた答えを返す承認 */
function counter(answer: boolean) {
  const asked: unknown[] = [];
  return { asked, ask: async (input: unknown) => (asked.push(input), answer) };
}

test("プロジェクトのチャットは、聞かずに共通へ移る予約ができ、作業が終わったら子チャットごと共通の作業フォルダへ移って続きを送る", async () => {
  const ctx = setup({ features: ["workplaceMove", "worktrees", "childChats"] });
  const { store, project } = ctx;
  const chatId = await mainChat(ctx);
  const common = commonOf(ctx);
  const child = await sendAndWait(ctx, { projectId: project.id, parentChatId: chatId, text: "子" });
  const { tools, release } = await busyTurn(ctx, chatId);
  const never = counter(false);
  // ほかのプロジェクトへは to: main だけ
  await assert.rejects(tools.move({ to: "new_worktree", branch: "feat/x", project: "共通" }, never.ask), /to: main だけ/);
  await assert.rejects(tools.move({ to: "main", project: project.name }, never.ask), /もうプロジェクト/);
  await assert.rejects(tools.move({ to: "main", project: "ない" }, never.ask), /見つかりません/);
  assert.match(await tools.move({ to: "main", project: "共通", continuation: "共通で調べる" }, never.ask), /共通へ移し、続きの指示を送ります/);
  assert.equal(never.asked.length, 0);
  release();
  await until(async () => (await continuations(ctx, chatId)).length === 1);
  await untilIdle(ctx, chatId);
  const moved = await chatOf(ctx, chatId);
  assert.deepEqual([moved.project_id, moved.worktree_path], [common.id, null]);
  assert.equal(store.chats.get(child)?.project_id, common.id);
});

test("ほかのプロジェクトへ頼み直しても、送信待ちを先に送らず、新しいほうへ移ってから続ける", async () => {
  const ctx = setup({ features: ["workplaceMove", "worktrees"] });
  const { api, provider, runner, store } = ctx;
  const chatId = await mainChat(ctx);
  const common = commonOf(ctx);
  const wt = (await api("POST /api/projects/:projectId/git/worktrees", { params: { projectId: ctx.project.id }, body: { branch: "feat/before" } })).body.find((w) => w.branch === "feat/before")!;
  const { tools, release } = await busyTurn(ctx, chatId);
  const { ask } = counter(false);
  await tools.move({ to: "worktree", worktree: "feat/before" }, ask);
  await api("POST /api/chats/:chatId/messages", { params: { chatId }, body: { text: "利用者の次の指示", when: "later" } });
  // 移す先が片付け中なので、作業の終わりで待つ
  const hold = runner.holdWorkplace({ roots: [wt.root], chatIds: [] });
  release();
  await until(() => runner.live(chatId).phase === "settling" && runner.turnEndWork.count() === 0);
  assert.match(await tools.move({ to: "main", project: "共通", continuation: "続き" }, ask), /前の予約を置き換えて、予約しました/);
  await until(() => provider.prompts.at(-1) === "利用者の次の指示");
  await untilIdle(ctx, chatId);
  hold.release();
  assert.equal(store.chats.get(chatId)?.project_id, common.id);
  assert.ok(provider.prompts.includes("続き") && provider.prompts.indexOf("続き") < provider.prompts.indexOf("利用者の次の指示"));
});

test("ほかのプロジェクトへ移す直前の取り消しは受けて、子チャットも移さない。移し始めたあとは断り、アプリの終了でも待つ仕事に数える", async () => {
  for (const late of [false, true]) {
    const ctx = setup({ features: ["workplaceMove", "worktrees", "childChats"] });
    const { store, project, runner } = ctx;
    const chatId = await mainChat(ctx);
    const common = commonOf(ctx);
    const child = await sendAndWait(ctx, { projectId: project.id, parentChatId: chatId, text: "子" });
    const seen: unknown[] = [];
    duringMove(ctx, {
      committing: (id) => void (late || (runner.cancelWorkplaceMove(id), seen.push("取り消した"))),
      committed: (id) => {
        if (!late) return;
        assert.throws(() => runner.cancelWorkplaceMove(id), /もう始めているので、取り消せません/);
        queueMicrotask(() => void seen.push(ctx.assembled.lingeringWork()));
      },
    });
    const { tools, release } = await busyTurn(ctx, chatId);
    await tools.move({ to: "main", project: "共通", continuation: "続き" }, counter(false).ask);
    release();
    await until(async () => seen.length === 1 && (!late || (await continuations(ctx, chatId)).length === 1));
    await untilIdle(ctx, chatId);
    const to = late ? common.id : project.id;
    assert.deepEqual([seen, [chatId, child].map((id) => store.chats.get(id)?.project_id)], [[late ? 1 : "取り消した"], [to, to]]);
    assert.equal((await continuations(ctx, chatId)).length, late ? 1 : 0);
  }
});

test("共通のチャットから利用者のプロジェクトへ移すのは、設定に従って聞く（書かせないなら聞かずに断る。子チャットからは移せない）", async () => {
  const ctx = setup({ features: ["workplaceMove", "worktrees", "childChats"] });
  const { store, project } = ctx;
  await mainChat(ctx);
  const common = commonOf(ctx);
  const chatId = await sendAndWait(ctx, { projectId: common.id, text: "相談" });
  const childId = await sendAndWait(ctx, { projectId: common.id, parentChatId: chatId, text: "子" });
  // 子チャットからは移せない
  const childTurn = await busyTurn(ctx, childId);
  await assert.rejects(childTurn.tools.move({ to: "main", project: project.name }, counter(true).ask), /子チャットはほかのプロジェクトへ移せません/);
  childTurn.release();
  await untilIdle(ctx, childId);
  // 書かせない → 聞かずに断る
  store.settings.update({ ai_write_other_projects: "off" });
  const first = await busyTurn(ctx, chatId);
  const off = counter(true);
  await assert.rejects(first.tools.move({ to: "main", project: project.name }, off.ask), /書くのを止めています/);
  assert.equal(off.asked.length, 0);
  // 毎回聞く → 断れば予約しない
  store.settings.update({ ai_write_other_projects: "ask" });
  const denied = counter(false);
  await assert.rejects(first.tools.move({ to: "main", project: project.name }, denied.ask), /利用者が断りました/);
  assert.equal(denied.asked.length, 1);
  // 許せば予約し、作業が終わったらプロジェクトの本体へ移る
  const allowed = counter(true);
  assert.match(await first.tools.move({ to: "main", project: project.name }, allowed.ask), new RegExp(`プロジェクト「${project.name}」へ移します`));
  first.release();
  await until(async () => (await chatOf(ctx, chatId)).project_id === project.id);
  await untilIdle(ctx, chatId);
  assert.deepEqual([(await chatOf(ctx, chatId)).worktree_path, store.chats.get(childId)?.project_id], [null, project.id]);
});

test("画面の「プロジェクトを変更」（POST /api/chats/:chatId/move）は、子チャットだけを移さずに断る（親を移せば子チャットも一緒に移る）", async () => {
  const ctx = setup({ features: ["workplaceMove", "childChats"] });
  const { api, store, project } = ctx;
  const other = store.projects.create({ name: "o", repo_path: tempDir(), provider: "claude" });
  const parentId = await sendAndWait(ctx, { projectId: project.id, text: "親" });
  const childId = await sendAndWait(ctx, { projectId: project.id, parentChatId: parentId, text: "子" });
  const refused = await api("POST /api/chats/:chatId/move", { params: { chatId: childId }, body: { project_id: other.id } });
  assert.equal(refused.status, 400);
  assert.match(refused.body.error ?? "", /子チャットはほかのプロジェクトへ移せません/);
  assert.equal(store.chats.get(childId)?.project_id, project.id);
  // 同じプロジェクトを指したときは、子チャットでもそのまま返す
  assert.equal((await api("POST /api/chats/:chatId/move", { params: { chatId: childId }, body: { project_id: project.id } })).status, 200);
  assert.equal((await api("POST /api/chats/:chatId/move", { params: { chatId: parentId }, body: { project_id: other.id } })).status, 200);
  assert.deepEqual([store.chats.get(parentId)?.project_id, store.chats.get(childId)?.project_id], [other.id, other.id]);
});

/** 移す先のプロジェクトと、会話のある親子のチャットと、画面からの移動 */
async function setupMove() {
  const ctx = setup({ features: ["workplaceMove", "childChats"] });
  const { api, store, project } = ctx;
  const other = store.projects.create({ name: "o", repo_path: tempDir(), provider: "claude" });
  const chatId = await sendAndWait(ctx, { projectId: project.id, text: "親" });
  const childId = await sendAndWait(ctx, { projectId: project.id, parentChatId: chatId, text: "子" });
  const move = (body: ProjectMoveBody, id = chatId) => api("POST /api/chats/:chatId/move", { params: { chatId: id }, body });
  return { ...ctx, other, chatId, childId, move };
}

test("画面からの移動でグループも頼むと、移すのと一緒に入る（グループなしのまま知らせない）。移す先のプロジェクトのものでなければ、移す前に断る", async () => {
  const { bus, store, project, other, chatId, childId, move } = await setupMove();
  const mine = store.groups.create(project.id, "元のグループ");
  const group = store.groups.create(other.id, "移す先のグループ");
  assert.deepEqual([(await move({ project_id: other.id, group_id: mine.id })).status, (await move({ project_id: other.id, group_id: 999 })).status], [400, 404]);
  assert.deepEqual([chatId, childId].map((id) => store.chats.get(id)?.project_id), [project.id, project.id]);
  const groups: (number | null)[] = [];
  bus.subscribe((e) => void (e.type === "chat" && e.chat.id === chatId && e.chat.project_id === other.id && groups.push(e.chat.group_id)));
  const moved = await move({ project_id: other.id, group_id: group.id });
  assert.deepEqual([moved.status, moved.body.project_id, moved.body.group_id], [200, other.id, group.id]);
  assert.deepEqual([...new Set(groups)], [group.id]);
  // 子チャットは一緒に移るが、グループには入らない
  assert.deepEqual([store.chats.get(childId)?.project_id, store.chats.get(childId)?.group_id], [other.id, null]);
});

test("画面からの移動で、会話を写す間に入れるグループが消えたら、グループなしで移す（入れたあとに消えたのと同じ）", async () => {
  const { provider, store, other, chatId, move } = await setupMove();
  const group = store.groups.create(other.id, "消えるグループ");
  provider.onCopy = async () => void store.groups.delete(group.id);
  assert.equal((await move({ project_id: other.id, group_id: group.id })).status, 200);
  assert.deepEqual([store.chats.get(chatId)?.project_id, store.chats.get(chatId)?.group_id], [other.id, null]);
});

test("画面からの移動で戻すのも頼むと（archived: false）、アーカイブ済みのものを、一緒にしまった子孫ごと戻す。頼まなければアーカイブ済みのまま移す", async () => {
  for (const restore of [true, false]) {
    const { store, other, chatId, childId, move } = await setupMove();
    store.chats.archive(chatId, true);
    const moved = await move({ project_id: other.id, ...(restore ? { archived: false } : {}) });
    assert.deepEqual([moved.status, moved.body.archived_at === null], [200, restore]);
    assert.deepEqual([chatId, childId].map((id) => [store.chats.get(id)?.project_id, store.chats.get(id)?.archived_at === null]), [[other.id, restore], [other.id, restore]]);
  }
});

test("画面からの移動で、もうそのプロジェクトにあるチャットは、頼まれたグループに入れる・戻すだけ（子チャットはグループに入れない）", async () => {
  const { provider, store, project, chatId, childId, move } = await setupMove();
  const group = store.groups.create(project.id, "グループ");
  provider.onCopy = () => Promise.reject(new Error("会話を写さない"));
  store.chats.archive(chatId, true);
  const moved = await move({ project_id: project.id, group_id: group.id, archived: false });
  assert.deepEqual([moved.status, moved.body.group_id, moved.body.archived_at], [200, group.id, null]);
  assert.equal((await move({ project_id: project.id, group_id: group.id }, childId)).status, 400);
});

test("移す先がアーカイブしたプロジェクトなら、画面の「プロジェクトを変更」は作業中かを見るより前に 409 で断り、移さない", async () => {
  const ctx = setup({ features: ["workplaceMove", "worktrees", "childChats"] });
  const { api, store, project } = ctx;
  const closed = closedProject(ctx, "しまった");
  const chatId = await mainChat(ctx);
  const { release } = await busyTurn(ctx, chatId);
  const refused = await api("POST /api/chats/:chatId/move", { params: { chatId }, body: { project_id: closed.id } });
  assert.equal(refused.status, 409);
  assert.match(refused.body.error ?? "", /アーカイブしたプロジェクト「しまった」へは、チャットを移せません/);
  release();
  await untilIdle(ctx, chatId);
  assert.equal(store.chats.get(chatId)?.project_id, project.id);
});

test("AI が予約したほかのプロジェクトへの移動は、作業が終わるまでに移す先がアーカイブされたら、子チャットも移さずに知らせる（移す関数の守り）", async () => {
  const ctx = setup({ features: ["workplaceMove", "worktrees", "childChats"] });
  const { store, project } = ctx;
  const chatId = await mainChat(ctx);
  const child = await sendAndWait(ctx, { projectId: project.id, parentChatId: chatId, text: "子" });
  const other = store.projects.create({ name: "o", repo_path: tempDir(), provider: "claude" });
  const { tools, release } = await busyTurn(ctx, chatId);
  assert.match(await tools.move({ to: "main", project: "o", continuation: "続ける" }, counter(false).ask), /プロジェクト「o」へ移し、続きの指示を送ります/);
  store.projects.update(other.id, { archived_at: new Date().toISOString() });
  release();
  const refusedNotice = (e: { type: string; data: unknown }) => e.type === "notice" && /アーカイブしたプロジェクト「o」へは、チャットを移せません/.test(JSON.stringify(e.data));
  await until(async () => (await eventsOf(ctx, chatId)).some(refusedNotice));
  await untilIdle(ctx, chatId);
  assert.deepEqual([store.chats.get(chatId)?.project_id, store.chats.get(child)?.project_id], [project.id, project.id]);
  assert.deepEqual(await continuations(ctx, chatId), []);
});

test("移す関数は、移す先がアーカイブしたプロジェクトならどの理由でも断り、元へ戻す returning のときだけ通す（ノートを移すのに失敗して戻すとき）", async () => {
  const ctx = setup({ features: ["workplaceMove"] });
  const { store, project, workplaceMover } = ctx;
  const other = store.projects.create({ name: "o", repo_path: tempDir(), provider: "claude" });
  const chatId = await sendAndWait(ctx, { projectId: project.id, text: "話す" });
  await workplaceMover(chatId, { worktreePath: null, projectId: other.id, reason: "project_moved" });
  store.projects.update(project.id, { archived_at: new Date().toISOString() });
  await assert.rejects(workplaceMover(chatId, { worktreePath: null, projectId: project.id, reason: "project_moved" }), /アーカイブしたプロジェクト「.+」へは、チャットを移せません/);
  assert.equal(store.chats.get(chatId)?.project_id, other.id);
  await workplaceMover(chatId, { worktreePath: null, projectId: project.id, reason: "project_moved", returning: true });
  assert.equal(store.chats.get(chatId)?.project_id, project.id);
});

test("移す関数が移せない先を断るときは、何も変えないうちに断る（会話・作業場所・区切りを変えず、止まったあとの再開の待ちも消さない）", async () => {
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
  await assert.rejects(workplaceMover(chatId, { worktreePath: null, projectId: closed.id, reason: "project_moved" }), /アーカイブしたプロジェクト「しまった」へは、チャットを移せません/);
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
  // 子孫ごとまとめて作業中に数えてから移すときと、1 件だけを数えて移すとき
  const [family, single] = [await waiting("まとめて"), await waiting("1 件")];
  await api("POST /api/chats/:chatId/move", { params: { chatId: family }, body: { project_id: other.id } });
  await workplaceMover(single, { worktreePath: null, projectId: other.id, reason: "project_moved" });
  assert.deepEqual([look(family), look(single)], [[other.id, "failed", null, null], [other.id, "failed", null, null]]);
});

test("プロジェクトを移すと、会話が続く AI でも自動圧縮の実測を消す（プロジェクトの設定で変わるため）。コンテキストの上限は残す", async () => {
  const ctx = setup({ features: ["workplaceMove"] });
  const { api, store, project } = ctx;
  const other = store.projects.create({ name: "別", repo_path: tempDir(), provider: "claude" });
  const chatId = await sendAndWait(ctx, { projectId: project.id, text: "1" });
  store.chats.update(chatId, { context_window: 1_000_000, context_auto_compact_window: 400_000, context_auto_compact_threshold: 367_000, context_auto_compact_enabled: true });
  const moved = (await api("POST /api/chats/:chatId/move", { params: { chatId }, body: { project_id: other.id } })).body;
  assert.ok(moved.session_id);
  assert.deepEqual([moved.context_window, moved.context_auto_compact_window, moved.context_auto_compact_threshold, moved.context_auto_compact_enabled], [1_000_000, null, null, null]);
});

test("プロジェクトを移すと、グループと手動の並びは外れる（元のプロジェクトの中のものなので。移した先では、まだ並べていないチャットになる）", async () => {
  const ctx = setup({ features: ["workplaceMove"] });
  const { api, store, project } = ctx;
  const other = store.projects.create({ name: "別", repo_path: tempDir(), provider: "claude" });
  const chatId = await sendAndWait(ctx, { projectId: project.id, text: "1" });
  store.chats.setGroup(chatId, store.groups.create(project.id, "g").id);
  store.chats.reorder(project.id, [chatId]);
  assert.equal(store.chats.get(chatId)?.position, 0);
  const moved = (await api("POST /api/chats/:chatId/move", { params: { chatId }, body: { project_id: other.id } })).body;
  assert.deepEqual([moved.project_id, moved.group_id, moved.position], [other.id, null, null]);
});

test("子チャットごと移している途中に、まだ順の来ていないチャットへ送った指示は、作業を始めさせずに預かり、全員を移し終えてから移した先で送る", async () => {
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

test("AI の予約で子チャットごと移すときも、途中で子チャットへ送った指示は、全員を移し終えてから移した先で送る", async () => {
  const ctx = setup({ features: ["workplaceMove", "worktrees", "childChats"] });
  const { provider, store, project } = ctx;
  const chatId = await mainChat(ctx);
  const common = commonOf(ctx);
  const children = [await sendAndWait(ctx, { projectId: project.id, parentChatId: chatId, text: "子 1" }), await sendAndWait(ctx, { projectId: project.id, parentChatId: chatId, text: "子 2" })];
  const { tools, release } = await busyTurn(ctx, chatId);
  await tools.move({ to: "main", project: "共通", continuation: "続き" }, counter(false).ask);
  sendMidway(ctx, [children[1]]);
  release();
  await until(() => provider.prompts.includes("続き") && provider.prompts.includes("途中で送った"));
  for (const id of [chatId, ...children]) await untilIdle(ctx, id);
  assert.deepEqual(await Promise.all(children.map((id) => movesAndSends(ctx, id))), [["子 1", "（移した）"], ["子 2", "（移した）", "途中で送った"]]);
  assert.deepEqual([chatId, ...children].map((id) => store.chats.get(id)?.project_id), [common.id, common.id, common.id]);
});
