// 実行の受付（Runner）のテスト: 作業場所を移してから送る予約。用意・移す・片付けは偽物で、手で進める（本物の Git の筋書きは app の scenarios）
import assert from "node:assert/strict";
import { test } from "vitest";
import type { MoveReservation } from "@shared/chat/reservation";
import { settle } from "@shared/foundation/testing/async";
import { until } from "@/app/core/testing/testCore";
import type { ChatQueueGate, ProviderHandoffPort } from "@/features/chat/core/ports";
import { ReservedMoveError } from "@/features/chat/core/reservedMover";
import { createChatRunner } from "@/features/chat/core/run/runner";
import { NEW, setupReserved, WORK } from "@/features/chat/core/run/testing/reservedChat";

test("作業中に予約する: 作業が終わったら用意して移り、頼む文を移した先で送る", async () => {
  const { runner, store, id, folder, gates, runs, row, said, reserve, provider } = await setupReserved();
  await reserve();
  assert.deepEqual([row()?.move.stage, row()?.move.wait, runs.length], ["waiting", null, 0]);
  gates[0]();
  await until(() => runs.length === 1);
  assert.deepEqual([runner.live(id).phase, runner.isBusy(id), said()], ["preparing", true, ["はじめ"]]);
  runs[0].make();
  assert.equal(store.outbox.reservations()[0].row.move.stage, "made");
  runs[0].finish();
  await until(() => gates.length === 2);
  assert.deepEqual([said(), store.chats.get(id)?.worktree_path, row(), provider.calls.length], [["はじめ", "実装して"], folder, null, 2]);
  gates[1]();
  await until(() => !runner.isBusy(id));
});

test("移すだけの予約: 移ったら行が消え、作業は始めない", async () => {
  const { runner, store, id, folder, making, runs, saved, provider } = await setupReserved();
  await making(null);
  runs[0].finish();
  await until(() => !runner.isBusy(id));
  assert.deepEqual([store.chats.get(id)?.worktree_path, saved(), provider.calls.length], [folder, [], 1]);
});

test("用意に失敗した: チャットを失敗にして知らせ、直してやり直すと、失敗の印を戻して始める", async () => {
  const { runner, store, id, making, runs, row } = await setupReserved();
  const failed: number[] = [];
  runner.onReservationFailed((chatId) => failed.push(chatId));
  const rowId = await making();
  runs[0].fail(new ReservedMoveError("その名前のブランチがもうあります", "name"));
  await until(() => !runner.isBusy(id));
  assert.deepEqual([row()?.move.wait, row()?.move.fix, store.chats.get(id)?.status, store.chats.get(id)?.error, failed], ["failed", "name", "failed", "その名前のブランチがもうあります", [id]]);
  await runner.startReservation(id, rowId, { fix: { to: { kind: "new", branch: "feat-y", base: null }, carry: false } });
  await until(() => runs.length === 2);
  assert.deepEqual([runs[1].move.to.branch, store.chats.get(id)?.status, store.chats.get(id)?.error], ["feat-y", "completed", null]);
  runner.cancelReservation(id, rowId);
  await until(() => !runner.isBusy(id));
});

test("用意の途中でやめる: 止めて片付けてから行を消し、後ろの指示は送らずに止め、印を登録した機能に戻させる", async () => {
  const { runner, id, making, runs, row, later, notices, provider } = await setupReserved();
  const gone: [string, string, number][] = [];
  const gate: ChatQueueGate = { kind: "g", check: async () => ({ ok: true }), onCancelled: (item, why) => void gone.push([item.text, why, runner.queueState(id).messages.length]) };
  runner.registerQueueGate(gate);
  const rowId = await making("実装して", { kind: "g", label: "依頼", payload: {} });
  runs[0].make();
  await runner.message(id, { text: "テストも流して", when: "later" });
  runner.cancelReservation(id, rowId);
  assert.equal(row()?.move.wait, "cancelling");
  await until(() => !runner.isBusy(id));
  assert.deepEqual([row(), later(), runner.queueState(id).paused, gone.map(([text, why]) => [text, why]), provider.calls.length], [null, ["テストも流して"], true, [["実装して", "cancelled"]], 1]);
  assert.match(notices().join(), /後ろの指示は送らずに止めています/);
});

test("戻しに失敗しても、予約の行は外れる", async () => {
  const { runner, id, row, reserve, gates } = await setupReserved();
  runner.registerQueueGate({
    kind: "g",
    check: async () => ({ ok: true }),
    onCancelled: () => {
      throw new Error("戻せません");
    },
  });
  const { id: rowId } = await reserve("実装して", { kind: "g", label: "依頼", payload: {} });
  runner.cancelReservation(id, rowId);
  assert.equal(row(), null);
  gates[0]();
  await until(() => !runner.isBusy(id));
});

test("印を登録した機能の後始末は、行を外したのを確定したあとで 1 回だけ行う（ほかのチャットの出来事を回すため）", async () => {
  const { runner, store, id, row, saved, reserve, gates } = await setupReserved();
  const seen: unknown[] = [];
  runner.registerQueueGate({ kind: "g", check: async () => ({ ok: true }), onCancelled: () => () => void seen.push([store.db.isTransaction, row(), saved().length]) });
  for (const text of ["実装して", "もう一度"]) {
    const { id: rowId } = await reserve(text, { kind: "g", label: "依頼", payload: {} });
    runner.cancelReservation(id, rowId);
  }
  assert.deepEqual(seen, [[false, null, 0], [false, null, 0]]);
  gates[0]();
  await until(() => !runner.isBusy(id));
});

test("依頼が古くなっていたら、用意せずに外して知らせる", async () => {
  const { runner, id, folder, reserve, gates, runs, row, notices } = await setupReserved();
  const seen: unknown[] = [];
  runner.registerQueueGate({
    kind: "g",
    check: async (_chat, _item, at) => {
      seen.push(at);
      return { ok: false, reason: "古い依頼です", notice: "古い依頼なので外しました" };
    },
  });
  await reserve("実装して", { kind: "g", label: "依頼", payload: {} });
  gates[0]();
  await until(() => !runner.isBusy(id) && row() === null);
  assert.deepEqual([runs.length, seen, notices()], [0, [{ when: "before_move", worktree_path: folder }], ["古い依頼なので外しました"]]);
});

test("移ったあとに送れなければ、行を残す。送らずに外すと、チャットは移った先に残る", async () => {
  const { runner, store, id, folder, making, runs, row, said } = await setupReserved();
  runner.registerQueueGate({ kind: "g", check: async (_chat, _item, { when }) => (when === "send" ? { ok: false, keep: true, reason: "前の担当がまだ作業中です", notice: "" } : { ok: true }) });
  const rowId = await making("実装して", { kind: "g", label: "依頼", payload: {} });
  runs[0].finish();
  await until(() => !runner.isBusy(id));
  assert.deepEqual([row()?.move.stage, row()?.move.wait, row()?.move.error, said()], ["moved", "unsent", "前の担当がまだ作業中です", ["はじめ"]]);
  runner.cancelReservation(id, rowId);
  assert.deepEqual([row(), store.chats.get(id)?.worktree_path], [null, folder]);
});

test("いまは送れないだけ（hold）の予約は、移る前でも送る前でも、古い依頼として外さずに残す", async () => {
  const { runner, id, making, runs, row, said } = await setupReserved();
  runner.registerQueueGate({ kind: "g", check: async () => ({ ok: false, hold: true, reason: "置き場を使えません", notice: "" }) });
  await making("実装して", { kind: "g", label: "依頼", payload: {} });
  runs[0].finish();
  await until(() => !runner.isBusy(id));
  assert.deepEqual([row()?.move.stage, row()?.move.wait, row()?.move.error, said()], ["moved", "unsent", "置き場を使えません", ["はじめ"]]);
});

test("用意の途中でアプリを終える: 片付けず行も段階も変えずに抜け、起動したら動かさずに待ち、始めると先に片付ける", async () => {
  const { runner, store, approvals, providers, usage, id, making, runs, cleaned, saved, project } = await setupReserved();
  const rowId = await making();
  runs[0].make();
  assert.equal(runner.turnEndWork.count(), 1);
  await runner.turnEndWork.settle();
  runner.shutdown();
  const move = saved()[0].move;
  assert.deepEqual([move?.stage, move?.wait, move?.work, cleaned.length], ["made", null, WORK, 0]);
  assert.deepEqual(store.chats.recoverInterrupted("中断しました"), []);

  const next = createChatRunner({ store, approvals, providers, usage });
  const again: MoveReservation[] = [];
  const order: string[] = [];
  next.provide({
    reservedMover: {
      plan: () => Promise.reject(new Error("呼ばれないはず")),
      run: async (_chat, m) => {
        order.push("用意");
        again.push(m);
        throw new Error("ここまで");
      },
      cleanup: async () => (order.push("片付け"), { note: "ワークツリーを残しました", done: true }),
      leave: () => Promise.reject(new Error("呼ばれないはず")),
    },
  });
  await settle();
  assert.deepEqual([next.reservationOf(id)?.move.wait, order], ["restarted", []]);
  // 送信待ちを止めていても、待っている予約は起動したときに聞く。画面へは作りかけの情報を出さない
  assert.deepEqual(next.restartResumes().map((r) => [r.chat_id, r.interrupted, r.reserved, r.messages[0].move?.work]), [[id, false, true, null]]);
  assert.deepEqual(next.live(id).queue.messages[0].move?.work, null);
  await next.startReservation(id, rowId);
  await until(() => !next.isBusy(id));
  assert.deepEqual([order, again[0].work, next.reservationOf(id)?.move.wait], [["片付け", "用意"], null, "failed"]);
  assert.equal(next.live(id).restart_resume, null, "答えたら、確かめから外れる");
  assert.equal(store.projects.get(project.id)?.id, project.id);
});

test("起動したときの再開の確かめ: 予約の行のボタンが決まる様子（引き継ぎ・片付け中・作業中）を、チャットの様子と同じに添える", async () => {
  const { runner, store, approvals, providers, usage, id, gates, making, runs } = await setupReserved();
  await making();
  runs[0].make();
  await runner.turnEndWork.settle();
  runner.shutdown();
  const handoff = { held: false };
  const providerHandoff = { pending: () => (handoff.held ? { eventId: 1, state: "uncertain", provider: "claude" } : null), onBoot: () => {} } as unknown as ProviderHandoffPort;
  const next = createChatRunner({ store, approvals, providers, usage, providerHandoff });
  await settle();
  const seen = () => {
    const [{ queue, working }] = next.restartResumes();
    return { waiting: queue.waiting, handoff: queue.handoff_held, workplace: queue.workplace_held === true, working };
  };
  const still = { waiting: "reservation", handoff: false, workplace: false, working: false };
  assert.deepEqual(seen(), still);
  handoff.held = true;
  assert.equal(seen().handoff, true);
  handoff.held = false;
  const hold = next.holdWorkplace({ roots: [], chatIds: [id] });
  assert.equal(seen().workplace, true);
  hold.release();
  await next.message(id, { text: "先にこちら" });
  await until(() => gates.length === 2);
  assert.equal(seen().working, true);
  gates[1]();
  await until(() => !next.isBusy(id));
});

test("会話を写し始めてからアプリを終える: 移り終えるのを待ち、頼む文は送らずに残す", async () => {
  const { runner, store, id, folder, making, runs, saved, said, provider } = await setupReserved();
  const rowId = await making();
  runs[0].hooks.lock();
  assert.throws(() => runner.cancelReservation(id, rowId), /もう移り始めている/);
  const settled = runner.turnEndWork.settle();
  await settle();
  runs[0].finish();
  await settled;
  assert.deepEqual([saved()[0].move?.stage, store.chats.get(id)?.worktree_path, said(), provider.calls.length], ["moved", folder, ["はじめ"], 1]);
});

test("予約は 1 件だけ。ほかのチャットの予約と同じ名前・AI の移動の予約があるときも断る", async () => {
  const { runner, store, project, id, reserve, gates } = await setupReserved();
  await reserve();
  await assert.rejects(reserve("もう 1 件"), /予約がもうあります/);
  const other = store.chats.create({ project_id: project.id, provider: "claude", title: "ほか", status: "completed" });
  await assert.rejects(
    runner.reserveMove(other.id, NEW, () => assert.fail("断る前に呼ばない")),
    /ほかの予約で使っています/,
  );
  await runner.cancelReservations([id, other.id]);
  runner.requireNoReservation(id, "アーカイブ");
  runner.reserveAtTurnEnd(id, { kind: "move_workplace", order: 20, label: "x", when: "completed", pauseQueue: false, run: async () => "done" });
  await assert.rejects(reserve(), /AI が、作業が終わったら/);
  runner.cancelTurnEnd(id, "move_workplace");
  gates[0]();
  await until(() => !runner.isBusy(id));
});

test("片付けられなければ、取り消しは断られ、作りかけの情報と予約が残る。片付けずに外せば、残したものを会話に書いて予約がなくなる", async () => {
  const { runner, id, making, runs, cleanup, cleaned, row, notices } = await setupReserved();
  const rowId = await making();
  runs[0].make();
  runs[0].fail(new Error("移せません"));
  await until(() => !runner.isBusy(id));
  Object.assign(cleanup, { note: "ディスクが見つかりません", done: false });
  await assert.rejects(runner.cancelReservations([id]), /ディスクが見つかりません/);
  assert.deepEqual([row()?.move.wait, row()?.move.work], ["failed", WORK]);
  assert.throws(() => runner.requireNoReservation(id, "アーカイブ"), /予約があるチャットはアーカイブできません/);
  assert.deepEqual([row()?.move.cleanup_failed, cleaned.length], [true, 1]);
  await runner.leaveReservation(id, rowId);
  assert.deepEqual([row(), cleaned.length, notices().at(-1)], [null, 1, "残したまま外しました（feat/x）"]);
  runner.requireNoReservation(id, "アーカイブ");
});
