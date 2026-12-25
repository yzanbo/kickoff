// 機能をまたぐ筋書き: 作業場所を移す予約が待っているチャットを、しまう・消す・移す操作（chat・workplaceMove・projects・childChats の守り）
import assert from "node:assert/strict";
import { test } from "vitest";
import type { ReserveMoveBody } from "@shared/chat/reservation";
import { errorOf, setup, until } from "@/app/core/testing/testServer";
import { eventsOf, isBusy } from "@/features/chat/core/testing";
import { gitIn } from "@/foundation/core/testing/gitRepo";
import { reserveMove } from "@/features/workplaceMove/core/reserve";
import { mainChat } from "@/features/workplaceMove/core/testing";

const newBranch = (branch: string): ReserveMoveBody => ({ to: { kind: "new", branch, base: null }, carry: false });

/** 作業中のチャット（release で終える） */
async function working() {
  const ctx = setup({ features: ["workplaceMove", "terminal", "worktrees", "childChats"] });
  const chatId = await mainChat(ctx, { "a.txt": "a\n" });
  const release = ctx.provider.hold();
  await ctx.api("POST /api/chats/:chatId/messages", { params: { chatId }, body: { text: "先の作業" } });
  await until(() => isBusy(ctx, chatId));
  return { ...ctx, chatId, release };
}

/** 予約したあと、いまの作業を途中で止めて、予約が答えを待っているチャット */
async function waiting() {
  const ctx = await working();
  const { runner, api, chatId } = ctx;
  await runner.reserveMove(chatId, newBranch("feat/x"), () => ({ text: "実装して" }));
  await api("POST /api/chats/:chatId/cancel", { params: { chatId } });
  await until(() => !runner.isBusy(chatId));
  assert.equal(runner.reservationOf(chatId)?.move.wait, "stopped");
  return ctx;
}

test("予約があるチャットは、アーカイブ・削除・巻き戻しを断り、予約をやめると行える", async () => {
  const { chatId, api, runner } = await waiting();
  const params = { chatId };
  const archive = () => api("PATCH /api/chats/:chatId", { params, body: { archived: true } });
  for (const res of [await archive(), await api("DELETE /api/chats/:chatId", { params })]) assert.deepEqual([res.status, /作業場所を移す予約がある/.test(errorOf(res))], [409, true], errorOf(res));
  assert.throws(() => runner.requireNoWork(chatId, "巻き戻し"), /予約があるチャットは巻き戻しできません/);
  await runner.cancelReservations([chatId]);
  assert.equal((await archive()).status, 200);
});

test("移れなかったら、待っている自分の予約があっても、作ったワークツリーをブランチごと消す", async () => {
  const ctx = setup({ features: ["workplaceMove", "terminal", "worktrees"] });
  const chatId = await mainChat(ctx, { "a.txt": "a\n" });
  ctx.provider.copyError = "壊れています";
  await ctx.runner.reserveMove(chatId, newBranch("feat/x"), () => ({ text: "実装して" }));
  await until(() => ctx.runner.reservationOf(chatId)?.move.wait === "failed");
  assert.doesNotMatch(ctx.runner.reservationOf(chatId)?.move.error ?? "", /残しました/);
  assert.equal(gitIn(ctx.project.repo_path)("branch", "--list", "feat/x"), "");
});

test("予約があるチャットのあるプロジェクトは、ゴミ箱に入れられない", async () => {
  const { api, project } = await waiting();
  const res = await api("DELETE /api/projects/:projectId", { params: { projectId: project.id } });
  assert.deepEqual([res.status, /に、作業場所を移す予約がある/.test(errorOf(res))], [409, true], errorOf(res));
});

test("利用者の予約があるチャットを、AI は別の作業場所へ移せない", async () => {
  const { store, runner, chatId } = await waiting();
  const deps = { store, runner } as unknown as Parameters<typeof reserveMove>[0];
  assert.throws(() => reserveMove(deps, chatId, { body: { worktree_path: null }, label: "本体", continuation: null }), /利用者が、作業場所を移す予約/);
});

test("利用者が予約すると、先に AI が頼んでいたアーカイブをやめて知らせる", async () => {
  const ctx = await working();
  const { runner, chatId, release } = ctx;
  let archived = false;
  const run = async () => {
    archived = true;
    return "done" as const;
  };
  runner.reserveAtTurnEnd(chatId, { kind: "archive_chat", key: String(chatId), order: 30, label: "アーカイブ", when: "any", pauseQueue: true, run });
  const { id } = await runner.reserveMove(chatId, newBranch("feat/x"), null);
  assert.equal(runner.hasTurnEnd(chatId, "archive_chat"), false);
  assert.ok((await eventsOf(ctx, chatId)).some((e) => e.type === "notice" && /アーカイブは行いません/.test(e.data.message)));
  runner.cancelReservation(chatId, id);
  release();
  await until(() => !runner.isBusy(chatId));
  assert.equal(archived, false);
});

test("新しいチャットの場所を用意している間は、子チャットを始めない", async () => {
  const { runner, store, project, api } = await waiting();
  const chat = store.chats.create({ project_id: project.id, provider: "claude", title: "新しい", status: "completed" });
  runner.addReserved(chat.id, await runner.planMove(null, project, newBranch("feat/y")), { text: "はじめ" }, { from_draft: null });
  await until(() => runner.reservationOf(chat.id)?.move.stage === "making");
  const res = await api("POST /api/chats/:chatId/children", { params: { chatId: chat.id }, body: { text: "子で聞く", inherit: false } });
  assert.equal(res.status, 409, errorOf(res));
  assert.deepEqual(store.chats.descendants(chat.id), []);
  await runner.cancelReservations([chat.id]);
});
