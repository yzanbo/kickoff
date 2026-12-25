// API のテスト: 頼むボタンで、作業場所を移してから頼む（予約）。押した瞬間に移して用意を待たずに返す・自動で進む間はロックし、人の答えを待つ間はロックせず
// 止まり方に出す・取りやめたら押す前へ戻り、選んだ内容も戻る・担当を外すのと作業場所の記録は送るとき・古くなった予約は外れる・つなぎ替える前に取りやめる。
// 予約そのものの動きは chat の runner.reservation.test.ts と app の scenarios/moveReservation.test.ts
import assert from "node:assert/strict";
import { test } from "vitest";
import { RESUME_PROMPT } from "@shared/chat/prompts";
import type { TaskStartDraft } from "@shared/tasks/startDraft";
import type { NewTaskChatBody, StartTaskChatBody, TaskPatch } from "@shared/tasks/types";
import { chatOf, isBusy, noticesOf, untilIdle } from "@/features/chat/core/testing";
import { errorOf, setup, until } from "@/app/core/testing/testServer";
import { gitRepo } from "@/foundation/core/testing/gitRepo";

const SLOW = 20_000;
const DRAFT: TaskStartDraft = {
  text: "直した文",
  stop: true,
  target: null,
  place: "new_worktree",
  branch: { prefix: null, suffix: "0001" },
  base: null,
  carry: true,
  provider: null,
  options: { model: "opus" },
};
const move = (branch: string): NonNullable<StartTaskChatBody["move"]> => ({ to: { kind: "new", branch, base: null }, carry: false });

async function prepare() {
  const t = setup({ features: ["tasks", "worktrees", "queue"] });
  gitRepo({ dir: t.project.repo_path, files: { "a.txt": "a\n" } });
  const projectId = t.project.id;
  const of = (number: number) => ({ projectId, number });
  const detail = async (number = 1) => (await t.api("GET /api/projects/:projectId/tasks/:number", { params: of(number) })).body;
  const patch = (number: number, body: TaskPatch) => t.api("PATCH /api/projects/:projectId/tasks/:number", { params: of(number), body });
  const startChat = (number: number, body: StartTaskChatBody) => t.api("POST /api/projects/:projectId/tasks/:number/start-chat", { params: of(number), body });
  const newChat = (number: number, body: NewTaskChatBody) => t.api("POST /api/projects/:projectId/tasks/:number/new-chat", { params: of(number), body });
  const link = (number: number, chatId: number, relink = false) => t.api("POST /api/projects/:projectId/tasks/:number/chats", { params: of(number), body: { chat_id: chatId, relink } });
  /** ステップを 1 つ書いて実装待ちにしたタスク */
  const waiting = async (number: number) => {
    await t.api("POST /api/projects/:projectId/tasks", { params: { projectId }, body: { name: `作業${number}` } });
    await t.api("POST /api/projects/:projectId/tasks/:number/steps", { params: of(number), body: { text: "作る" } });
    assert.equal((await patch(number, { state: "impl_waiting", via: "menu" })).status, 200);
  };
  const chat = (title: string) => t.store.chats.create({ project_id: projectId, provider: "claude", title, status: "completed" }).id;
  const send = (chatId: number, text: string) => t.api("POST /api/chats/:chatId/messages", { params: { chatId }, body: { text } });
  /** 作業中にする（release で終える） */
  const busy = async (chatId: number, text = "先の作業") => {
    const release = t.provider.hold();
    await send(chatId, text);
    await until(() => t.provider.prompts.at(-1) === text);
    return release;
  };
  const row = (chatId: number) => t.runner.reservationOf(chatId);
  const cancel = (chatId: number) => t.api("POST /api/chats/:chatId/reservation/cancel", { params: { chatId }, body: { id: row(chatId)?.id ?? "" } });
  /** 頼んだチャットの作業を止めて、予約が人の答えを待つようにする */
  const stopped = async (chatId: number) => {
    t.runner.cancel(chatId);
    await until(() => row(chatId)?.move.wait === "stopped");
  };
  /** 予約が済んで、頼んだ文の作業も終わるまで待つ */
  const done = async (chatId: number) => {
    await until(() => row(chatId) === null, SLOW);
    await untilIdle(t, chatId, SLOW);
  };
  return { ...t, projectId, detail, patch, startChat, newChat, link, waiting, chat, send, busy, row, cancel, stopped, done };
}

test("作業中のチャットに予約して頼む: すぐ移して返し、ロックする。やめると、状態・担当が押す前へ戻り、選んだ内容が戻る。既定に戻すと消える", async () => {
  const t = await prepare();
  await t.waiting(1);
  const before = await t.detail();
  const id = t.chat("相談");
  const release = await t.busy(id);
  const asked = await t.startChat(1, { chat_id: id, text: "実装して", kind: "execute", move: move("task/0001"), draft: DRAFT });
  assert.deepEqual([asked.status, asked.body.result], [200, "reserved"], errorOf(asked));
  const { task, chat_moves, start_drafts, impl_workplace } = asked.body.detail;
  assert.deepEqual([task.state, task.worker_chat_id, task.lock?.kind, task.lock?.chat_id], ["impl_step_writing", id, "reserved", id]);
  assert.deepEqual([start_drafts, impl_workplace.recorded], [{}, false]);
  // 予約の移す先は、タスクのチャットの分だけ出す
  assert.deepEqual(chat_moves, []);
  assert.match(errorOf(await t.patch(1, { state: "impl_waiting", via: "menu" })), /作業場所を移してから始める予約があります/);

  assert.equal((await t.cancel(id)).status, 200);
  const after = await t.detail();
  assert.deepEqual([after.task.state, after.task.state_changed_at, after.task.worker_chat_id, after.task.lock], ["impl_waiting", before.task.state_changed_at, null, null]);
  assert.deepEqual([after.start_drafts, after.events], [{ execute: DRAFT }, before.events]);
  const cleared = await t.api("DELETE /api/projects/:projectId/tasks/:number/start-drafts/:kind", { params: { projectId: t.projectId, number: 1, kind: "execute" } });
  assert.deepEqual([cleared.status, cleared.body.start_drafts], [200, {}]);
  release();
  await untilIdle(t, id);
  assert.deepEqual(t.provider.prompts, ["先の作業"]);
});

test("ほかのタスクの担当のチャットに予約すると、送るまでは前のタスクの担当のまま。送るときに外れ、実装の作業場所も記録する。戻した内容は、始めると消える", async () => {
  const t = await prepare();
  await t.waiting(1);
  await t.waiting(2);
  const id = t.chat("使い回す");
  const release = t.provider.hold();
  assert.equal((await t.startChat(1, { chat_id: id, text: "1 を実装して", kind: "execute" })).status, 200);
  await until(() => t.provider.prompts.length === 1);
  await t.startChat(2, { chat_id: id, text: "2 を実装して", kind: "execute", move: move("task/0002"), draft: DRAFT });
  await t.cancel(id);
  assert.deepEqual((await t.detail(2)).start_drafts, { execute: DRAFT });
  const asked = await t.startChat(2, { chat_id: id, text: "2 を実装して", kind: "execute", move: move("task/0002"), draft: DRAFT });
  assert.deepEqual([asked.body.result, asked.body.detail.start_drafts], ["reserved", {}]);
  const [first, second] = [await t.detail(1), await t.detail(2)];
  assert.deepEqual([first.task.worker_chat_id, first.task.lock?.kind, second.task.worker_chat_id, second.task.lock?.kind], [id, "busy", id, "reserved"]);
  release();
  await t.done(id);
  const [one, two] = [await t.detail(1), await t.detail(2)];
  assert.deepEqual([one.task.worker_chat_id, two.task.worker_chat_id, two.task.state], [null, id, "impl_step_writing"]);
  const { worktree_path } = await chatOf(t, id);
  assert.ok(worktree_path);
  assert.deepEqual(two.impl_workplace, { kind: "worktree", worktree_path, branch: "task/0002", recorded: true });
});

test("前の作業が止まって答えを待つ間は、ロックせず、止まり方に出す。人が状態を移すと、古くなった予約が外れて知らせが残る", async () => {
  const t = await prepare();
  await t.waiting(1);
  const id = t.chat("相談");
  await t.busy(id);
  await t.startChat(1, { chat_id: id, text: "実装して", kind: "execute", move: move("task/0001"), draft: DRAFT });
  await t.stopped(id);
  const held = await t.detail();
  assert.deepEqual([held.task.lock, held.stall?.kind, held.stall?.chat.id], [null, "reservation", id]);

  assert.equal((await t.patch(1, { state: "impl_waiting", via: "menu" })).status, 200);
  await until(() => t.row(id) === null);
  assert.ok((await noticesOf(t, id)).some((n) => n.includes("0001")), "外した知らせが残る");
  // 人が選んだ状態のまま（押す前へは戻さない）
  assert.deepEqual([(await t.detail()).task.state, (await t.detail()).start_drafts], ["impl_waiting", {}]);
  await untilIdle(t, id);
  assert.equal(t.provider.prompts.includes("実装して"), false);
});

test("待っている間に［続ける］をほかのチャットへ頼み直すと、古い予約は外れ、新しい担当はそのまま", async () => {
  const t = await prepare();
  await t.waiting(1);
  await t.patch(1, { state: "implementing", via: "start" });
  const [first, second] = [t.chat("前"), t.chat("後")];
  const release = await t.busy(first);
  await t.startChat(1, { chat_id: first, text: "続けて", kind: "continue", move: move("task/0001") });
  await t.stopped(first);
  release();
  const again = await t.startChat(1, { chat_id: second, text: "こちらで続けて", kind: "continue" });
  assert.equal(again.status, 200, errorOf(again));
  await until(() => t.row(first) === null);
  await untilIdle(t, second);
  const { task } = await t.detail();
  assert.deepEqual([task.state, task.worker_chat_id], ["implementing", second]);
  assert.equal(t.provider.prompts.includes("続けて"), false);
});

test("つなぎ替える・外すと、先に予約を取りやめ、前のタスクが押す前へ戻る。つなげないときは取りやめない", async () => {
  const t = await prepare();
  await t.waiting(1);
  await t.waiting(2);
  const id = t.chat("相談");
  assert.equal((await t.link(1, id)).status, 201);
  const release = await t.busy(id);
  const reserve = () => t.startChat(1, { chat_id: id, text: "実装して", kind: "execute", move: move("task/0001"), draft: DRAFT });
  const asked = await reserve();
  assert.deepEqual(
    asked.body.detail.chat_moves.map((m) => [m.chat_id, m.label.includes("task/0001")]),
    [[id, true]],
  );

  assert.equal((await t.link(2, id)).status, 409);
  assert.ok(t.row(id));
  assert.equal((await t.link(2, id, true)).status, 201);
  assert.equal(t.row(id), null);
  assert.deepEqual([(await t.detail(1)).task.state, (await t.detail(1)).start_drafts], ["impl_waiting", { execute: DRAFT }]);

  assert.equal((await t.link(1, id, true)).status, 201);
  await reserve();
  const unlinked = await t.api("DELETE /api/projects/:projectId/tasks/:number/chats/:chatId", { params: { projectId: t.projectId, number: 1, chatId: id } });
  assert.deepEqual([unlinked.status, unlinked.body.task.state, unlinked.body.chats, t.row(id)], [200, "impl_waiting", [], null]);
  release();
  await untilIdle(t, id);
});

test("新しいチャットと新しいワークツリーで頼み、用意の間にやめると、タスクが押す前へ戻り、選んだ内容が戻る。同じ名前の予約は断り、タスクもそのまま", async () => {
  const t = await prepare();
  await t.waiting(1);
  await t.waiting(2);
  const made = await t.newChat(1, { text: "実装して", kind: "execute", new_worktree_branch: "task/0001", draft: DRAFT });
  assert.equal(made.status, 201, errorOf(made));
  const { id } = made.body.chat;
  assert.deepEqual([made.body.detail.task.state, made.body.detail.task.worker_chat_id, made.body.detail.task.lock?.kind], ["impl_step_writing", id, "reserved"]);
  const same = await t.newChat(2, { text: "実装して", kind: "execute", new_worktree_branch: "Task/0001" });
  assert.equal(same.status, 409);
  assert.deepEqual([(await t.detail(2)).task.state, (await t.detail(2)).task.worker_chat_id], ["impl_waiting", null]);

  await t.runner.cancelReservations([id]);
  const after = await t.detail(1);
  assert.deepEqual([after.task.state, after.task.worker_chat_id, after.start_drafts], ["impl_waiting", null, { execute: DRAFT }]);
  assert.deepEqual(t.provider.prompts, []);
});

test("予約して頼む間に、前の担当がこのタスクの作業を始めていたら、送らずに残す。終わってから［送る］と始まる", async () => {
  const t = await prepare();
  await t.waiting(1);
  await t.patch(1, { state: "implementing", via: "start" });
  const [before, next] = [t.chat("前の担当"), t.chat("次の担当")];
  await t.startChat(1, { chat_id: before, text: "続けて", kind: "continue" });
  await untilIdle(t, before);
  const releaseNext = await t.busy(next);
  await t.startChat(1, { chat_id: next, text: "こちらで続けて", kind: "continue", move: move("task/0001") });
  const releaseBefore = await t.busy(before, "人が続きを頼んだ");
  releaseNext();
  await until(() => t.row(next)?.move.wait === "unsent", SLOW);
  const { stall } = await t.detail();
  assert.ok(stall?.kind === "reservation" && stall.error?.includes("前の担当"));
  releaseBefore();
  await untilIdle(t, before);
  await t.runner.startReservation(next, t.row(next)?.id ?? "");
  await t.done(next);
  assert.equal(t.provider.prompts.at(-1), "こちらで続けて");
  assert.equal(await isBusy(t, next), false);
});

test("実装後レビュー: 前に作業場所の予約があれば、移す先で照らし合わせ、その後ろに並べて移った先で始める", async () => {
  const t = await prepare();
  await t.waiting(1);
  const made = await t.newChat(1, { text: "実装して", kind: "execute", new_worktree_branch: "task/0001" });
  await t.done(made.body.chat.id);
  await t.patch(1, { state: "impl_review_waiting", via: "menu" });
  const wt = (await chatOf(t, made.body.chat.id)).worktree_path ?? "";
  const reviewer = t.chat("レビュー");
  await t.link(1, reviewer);
  const review = () => t.api("POST /api/projects/:projectId/tasks/:number/review-chat", { params: { projectId: t.projectId, number: 1 }, body: { chat_id: reviewer, text: "レビューして" } });
  assert.match(errorOf(await review()), /実装した作業場所と異なる/);
  const release = await t.busy(reviewer);
  await t.runner.reserveMove(reviewer, { to: { kind: "existing", path: wt }, carry: false }, null);
  const asked = await review();
  assert.deepEqual([asked.status, asked.body.result], [200, "queued"], errorOf(asked));
  release();
  await until(() => t.provider.prompts.at(-1) === "レビューして", SLOW);
  await untilIdle(t, reviewer, SLOW);
  assert.equal((await chatOf(t, reviewer)).worktree_path, wt);
  const { task, reviews } = await t.detail();
  assert.deepEqual([task.state, reviews.length], ["impl_reviewing", 1]);
});

test("実装した作業場所へ移す予約があるチャットには、移る前でも実装後レビューを頼める（予約の後ろに並び、移った先で回が始まる）", async () => {
  const t = await prepare();
  await t.waiting(1);
  const made = await t.api("POST /api/projects/:projectId/git/worktrees", { params: { projectId: t.projectId }, body: { branch: "task/0001" } });
  const wt = made.body.find((w) => w.branch === "task/0001")!.path;
  await t.api("PUT /api/projects/:projectId/tasks/:number/impl-workplace", { params: { projectId: t.projectId, number: 1 }, body: { kind: "worktree", worktree_path: wt } });
  await t.patch(1, { state: "impl_review_waiting", via: "menu" });
  const id = t.chat("レビュー");
  await t.link(1, id);
  const review = () => t.api("POST /api/projects/:projectId/tasks/:number/review-chat", { params: { projectId: t.projectId, number: 1 }, body: { chat_id: id, text: "レビューして" } });
  assert.match(errorOf(await review()), /実装した作業場所と異なる/);
  const release = await t.busy(id);
  await t.api("POST /api/chats/:chatId/workplace", { params: { chatId: id }, body: { worktree_path: wt } });
  assert.deepEqual((await t.detail()).chat_moves.map((m) => m.worktree_path), [wt]);
  const asked = await review();
  assert.equal(asked.status, 200, errorOf(asked));
  release();
  await until(() => t.provider.prompts.at(-1)?.includes("レビューして") === true, SLOW);
  await untilIdle(t, id, SLOW);
  assert.equal((await chatOf(t, id)).worktree_path, wt);
  assert.deepEqual((await t.detail()).reviews.map((r) => [r.side, r.worktree_path]), [["impl", wt]]);
});

test("止まって待つ予約があるチャットへ「いまのまま」で頼むと、手が空いていてもその後ろに並び、移った先で始まる", async () => {
  const t = await prepare();
  await t.waiting(1);
  const made = await t.api("POST /api/projects/:projectId/git/worktrees", { params: { projectId: t.projectId }, body: { branch: "feat/a" } });
  const wt = made.body.find((w) => w.branch === "feat/a")!.path;
  const id = t.chat("実装");
  const release = await t.busy(id);
  await t.api("POST /api/chats/:chatId/workplace", { params: { chatId: id }, body: { worktree_path: wt } });
  await t.stopped(id);
  release();
  const asked = await t.startChat(1, { chat_id: id, text: "実装して", kind: "execute" });
  assert.deepEqual([asked.status, asked.body.result, t.provider.prompts.includes("実装して"), (await t.detail()).impl_workplace.recorded], [200, "queued", false, false]);
  await t.runner.startReservation(id, t.row(id)?.id ?? "");
  await until(() => t.provider.prompts.at(-1) === "実装して", SLOW);
  await untilIdle(t, id, SLOW);
  const { impl_workplace: impl } = await t.detail();
  assert.deepEqual([(await chatOf(t, id)).worktree_path, impl.kind === "worktree" && impl.worktree_path], [wt, wt]);
});

test("予約して頼んだあとに前の担当へ頼んだ別の作業は、通信が切れても自動で再開し、予約を送っても取り消さない", async () => {
  const t = await prepare();
  await t.waiting(1);
  await t.patch(1, { state: "implementing", via: "start" });
  const [before, next] = [t.chat("前の担当"), t.chat("次の担当")];
  await t.startChat(1, { chat_id: before, text: "続けて", kind: "continue" });
  await untilIdle(t, before);
  const release = await t.busy(next);
  await t.startChat(1, { chat_id: next, text: "こちらで続けて", kind: "continue", move: move("task/0001") });
  await t.stopped(next);
  release();
  const reservedAt = t.k.clock.iso();
  await until(() => t.k.clock.iso() > reservedAt);
  /** 前の担当へ別の作業を頼み、通信が切れて再開を待つまで待つ */
  const cutOff = async (text: string) => {
    t.network.online = false;
    t.provider.networkFailures = 1;
    await t.send(before, text);
    await until(() => t.runner.live(before).reconnect !== null);
  };
  await cutOff("別の相談");
  t.network.online = true;
  await until(() => t.provider.prompts.at(-1)?.startsWith(RESUME_PROMPT) === true && t.runner.stoppedWork(before) === null, SLOW);
  await untilIdle(t, before);
  await cutOff("別の相談の続き");
  await t.runner.startReservation(next, t.row(next)?.id ?? "");
  await t.done(next);
  assert.deepEqual([t.provider.prompts.at(-1), t.runner.stoppedWork(before) !== null], ["こちらで続けて", true]);
});

test("取りやめたとき、待つ間にほかのタスクへつないだ前の担当は戻さず、待つ間に記録した実装の作業場所は残す", async () => {
  const t = await prepare();
  await t.waiting(1);
  await t.waiting(2);
  await t.patch(1, { state: "implementing", via: "start" });
  const [before, next] = [t.chat("前の担当"), t.chat("次の担当")];
  await t.startChat(1, { chat_id: before, text: "続けて", kind: "continue" });
  await untilIdle(t, before);
  const release = await t.busy(next);
  await t.startChat(1, { chat_id: next, text: "こちらで続けて", kind: "continue", move: move("task/0001") });
  assert.equal((await t.link(2, before, true)).status, 201);
  const made = await t.api("POST /api/projects/:projectId/git/worktrees", { params: { projectId: t.projectId }, body: { branch: "feat/a" } });
  const wt = made.body.find((w) => w.branch === "feat/a")!.path;
  assert.equal((await t.api("PUT /api/projects/:projectId/tasks/:number/impl-workplace", { params: { projectId: t.projectId, number: 1 }, body: { kind: "worktree", worktree_path: wt } })).status, 200);
  assert.equal((await t.cancel(next)).status, 200);
  const { task, impl_workplace: impl } = await t.detail();
  assert.deepEqual([task.state, task.worker_chat_id, impl.kind === "worktree" && impl.worktree_path], ["implementing", null, wt]);
  release();
  await untilIdle(t, next);
});
