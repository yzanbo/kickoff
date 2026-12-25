// 実行の受付（Runner）のテスト: 作業場所を移してから送る予約。用意・移す・片付けは偽物で、手で進める（本物の Git の筋書きは app の scenarios）
import assert from "node:assert/strict";
import { test } from "vitest";
import type { MoveReservation, ReserveMoveBody } from "@shared/chat/reservation";
import type { QueuedMessage } from "@shared/chat/types";
import { settle } from "@shared/foundation/testing/async";
import { setupCore, until } from "@/app/core/testing/testCore";
import { gatedScript, ScriptedProvider } from "@/features/ai/core/testing";
import type { ChatQueueGate } from "@/features/chat/core/ports";
import { ReservedMoveError, type ReservedMoveHooks, type ReservedMover } from "@/features/chat/core/reservedMover";
import { createChatRunner } from "@/features/chat/core/run/runner";
import { tx } from "@/foundation/core/db/tx";
import { tempDir } from "@/foundation/core/testing/tempDir";

const NEW: ReserveMoveBody = { to: { kind: "new", branch: "feat/x", base: null }, carry: false };
const WORK = { made: "feat/x" };

/** 作業中のチャットと、手で進める移す関数。gates = 動いている作業を終わらせる（順に） */
async function setup() {
  const { script, gates } = gatedScript();
  const core = setupCore(new ScriptedProvider(script));
  const { runner, store, project } = core;
  const folder = tempDir();
  const runs: { move: MoveReservation; hooks: ReservedMoveHooks; make(): void; finish(): void; fail(e: unknown): void }[] = [];
  const cleaned: MoveReservation[] = [];
  const cleanup = { note: null as string | null, done: true };
  const mover: ReservedMover = {
    plan: async (_project, chat, { to, carry }) => ({
      to: to.kind === "new" ? { kind: "new", branch: to.branch, base: to.base, path: to.branch === "feat/x" ? folder : `${folder}-${to.branch}`, label: `新しいワークツリー（${to.branch}）` } : { kind: "main", branch: null, base: null, path: null, label: "本体" },
      from: chat?.worktree_path ?? null,
      carry,
    }),
    run: (chat, move, hooks) =>
      new Promise((resolve, reject) => {
        hooks.signal.addEventListener("abort", () => {
          // 本物と同じ: 取りやめたら片付けてから投げ、アプリの終了なら片付けずに投げる
          if (hooks.signal.reason === "cancel") hooks.save({ work: null });
          reject(new Error("途中で止めました"));
        });
        runs.push({
          move,
          hooks,
          make: () => hooks.save({ stage: "made", work: WORK }),
          finish: () => {
            tx(store.db, () => {
              store.chats.write(chat.id, { worktree_path: move.to.path });
              hooks.writeMoved();
            });
            hooks.movedCommitted();
            resolve();
          },
          fail: reject,
        });
      }),
    cleanup: async (_chat, move) => {
      cleaned.push(move);
      return cleanup;
    },
    leave: async (_chat, move) => `残したまま外しました（${String(move.work?.made)}）`,
  };
  runner.provide({ reservedMover: mover });
  const chat = await runner.start({ projectId: project.id, prompt: "はじめ" });
  await until(() => gates.length === 1);
  const { id } = chat;
  const row = () => runner.reservationOf(id);
  const later = () => runner.queueState(id).messages.map((m) => m.text);
  const saved = () => store.outbox.get(id)?.later ?? [];
  const said = () => store.events.list(id).flatMap((e) => (e.type === "user" ? [e.data.text] : []));
  const notices = () => store.events.list(id).flatMap((e) => (e.type === "notice" ? [e.data.message] : []));
  const reserve = (text: string | null = "実装して", gate?: QueuedMessage["gate"]) => runner.reserveMove(id, NEW, text === null ? null : () => ({ text, ...(gate ? { gate } : {}) }));
  /** 予約して、いまの作業を終わらせ、用意に入るまで待つ */
  const making = async (...args: Parameters<typeof reserve>) => {
    const { id: rowId } = await reserve(...args);
    gates[0]();
    await until(() => runs.length === 1);
    return rowId;
  };
  return { ...core, id, folder, gates, runs, cleaned, cleanup, row, later, saved, said, notices, reserve, making };
}

test("作業中に予約する: 作業が終わったら用意して移り、頼む文を移した先で送る", async () => {
  const { runner, store, id, folder, gates, runs, row, said, reserve, provider } = await setup();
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
  const { runner, store, id, folder, making, runs, saved, provider } = await setup();
  await making(null);
  runs[0].finish();
  await until(() => !runner.isBusy(id));
  assert.deepEqual([store.chats.get(id)?.worktree_path, saved(), provider.calls.length], [folder, [], 1]);
});

test("用意に失敗した: チャットを失敗にして知らせ、直してやり直すと、失敗の印を戻して始める", async () => {
  const { runner, store, id, making, runs, row } = await setup();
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
  const { runner, id, making, runs, row, later, notices, provider } = await setup();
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
  const { runner, id, row, reserve, gates } = await setup();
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

test("依頼が古くなっていたら、用意せずに外して知らせる", async () => {
  const { runner, id, folder, reserve, gates, runs, row, notices } = await setup();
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
  const { runner, store, id, folder, making, runs, row, said } = await setup();
  runner.registerQueueGate({ kind: "g", check: async (_chat, _item, { when }) => (when === "send" ? { ok: false, keep: true, reason: "前の担当がまだ作業中です", notice: "" } : { ok: true }) });
  const rowId = await making("実装して", { kind: "g", label: "依頼", payload: {} });
  runs[0].finish();
  await until(() => !runner.isBusy(id));
  assert.deepEqual([row()?.move.stage, row()?.move.wait, row()?.move.error, said()], ["moved", "unsent", "前の担当がまだ作業中です", ["はじめ"]]);
  runner.cancelReservation(id, rowId);
  assert.deepEqual([row(), store.chats.get(id)?.worktree_path], [null, folder]);
});

test("用意の途中でアプリを終える: 片付けず行も段階も変えずに抜け、起動したら動かさずに待ち、始めると先に片付ける", async () => {
  const { runner, store, approvals, providers, usage, id, making, runs, cleaned, saved, project } = await setup();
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

test("会話を写し始めてからアプリを終える: 移り終えるのを待ち、頼む文は送らずに残す", async () => {
  const { runner, store, id, folder, making, runs, saved, said, provider } = await setup();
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
  const { runner, store, project, id, reserve, gates } = await setup();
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
  const { runner, id, making, runs, cleanup, cleaned, row, notices } = await setup();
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
