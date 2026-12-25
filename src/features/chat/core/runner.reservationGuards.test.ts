// 実行の受付（Runner）のテスト: 作業場所を移してから送る予約の守り（違う場所で始めない・止めたら送らない・戻しをまとめて書く・終了と起動の間で失わない）
import assert from "node:assert/strict";
import { test, vi } from "vitest";
import { until } from "@/app/core/testing/testCore";
import type { ChatQueueGate } from "@/features/chat/core/ports";
import { createChatRunner } from "@/features/chat/core/run/runner";
import { NEW, setupReserved } from "@/features/chat/core/run/testing/reservedChat";

const MARK = { kind: "g", label: "依頼", payload: {} };
const gateOf = (over: Partial<ChatQueueGate>): ChatQueueGate => ({ kind: "g", check: async () => ({ ok: true }), ...over });

test("移ったあとにチャットが移した先から離れていたら、頼む文を送らず、移す先を選び直してもらう", async () => {
  const { runner, store, id, folder, making, runs, row, said, provider } = await setupReserved();
  let busy = true;
  runner.registerQueueGate(gateOf({ check: async (_chat, _item, { when }) => (when === "send" && busy ? { ok: false, keep: true, reason: "前の担当が作業中です", notice: "" } : { ok: true }) }));
  const rowId = await making("実装して", MARK);
  runs[0].finish();
  await until(() => row()?.move.wait === "unsent");
  assert.equal(store.chats.get(id)?.worktree_path, folder);
  // 移したあとに、ワークツリーを片付けて本体へ戻った
  store.chats.write(id, { worktree_path: null });
  busy = false;
  await runner.startReservation(id, rowId);
  await until(() => !runner.isBusy(id));
  assert.deepEqual([row()?.move.wait, row()?.move.fix, said(), provider.calls.length], ["failed", "target", ["はじめ"], 1]);
});

test("頼む文を送る準備の間に停止を押すと、照らし合わせの途中でも文の組み立ての途中でも、始めずに行を残す", async () => {
  for (const at of ["照らし合わせ", "組み立て"]) {
    const { runner, id, making, runs, row, said, provider } = await setupReserved();
    const stop = () => runner.cancel(id);
    runner.registerQueueGate(
      gateOf({
        check: async (_chat, _item, { when }) => {
          if (when === "send" && at === "照らし合わせ") stop();
          return { ok: true };
        },
      }),
    );
    await making("実装して", MARK);
    if (at === "組み立て") Object.assign(provider, { isLocalCommand: () => (stop(), false) });
    runs[0].finish();
    await until(() => !runner.isBusy(id));
    assert.deepEqual([row()?.move.stage, row()?.move.wait, said(), provider.calls.length], ["moved", "unsent", ["はじめ"], 1], at);
  }
});

test("行を外すのと、印を登録した機能の戻しは 1 つのトランザクションで書く。戻しの途中で失敗したら、書きかけた分だけを取り消して行は外す", async () => {
  const { runner, store, id, reserve, saved, gates } = await setupReserved();
  const seen: unknown[] = [];
  runner.registerQueueGate(
    gateOf({
      onCancelled: () => {
        seen.push(store.db.isTransaction, saved().length);
        store.chats.write(id, { title: "戻しかけ" });
        throw new Error("戻せません");
      },
    }),
  );
  const title = store.chats.get(id)?.title;
  const { id: rowId } = await reserve("実装して", MARK);
  runner.cancelReservation(id, rowId);
  assert.deepEqual([seen, saved(), store.chats.get(id)?.title], [[true, 0], [], title]);
  gates[0]();
  await until(() => !runner.isBusy(id));
});

test("画面へ戻す文を書けなければ、予約の行も残す（文だけが消えない）", async () => {
  const { runner, store, project } = await setupReserved();
  const planned = await runner.planMove(null, project, { to: { kind: "new", branch: "feat-new", base: null }, carry: false });
  const chat = await runner.startReserved({ projectId: project.id, prompt: "作って" }, planned, { titled: false });
  await until(() => runner.reservationOf(chat.id)?.move.stage === "making");
  vi.spyOn(store.returnedDrafts, "add").mockImplementation(() => {
    throw new Error("書けません");
  });
  runner.cancelReservation(chat.id, runner.reservationOf(chat.id)!.id);
  await until(() => vi.mocked(store.returnedDrafts.add).mock.calls.length === 1);
  await runner.turnEndWork.settle();
  assert.deepEqual(store.outbox.get(chat.id)?.later.map((m) => m.text), ["作って"]);
});

test("アプリの終了に入ったあとに作業が終わっても、新しい用意は始めない", async () => {
  const { runner, id, reserve, gates, runs, saved } = await setupReserved();
  await reserve();
  await runner.turnEndWork.settle();
  gates[0]();
  await until(() => saved()[0]?.move?.stage === "making");
  await runner.turnEndWork.settle();
  assert.deepEqual([runs.length, runner.turnEndWork.count()], [0, 0]);
  assert.equal(runner.reservationOf(id)?.text, "実装して");
});

test("用意に失敗したあとに別の作業が失敗していたら、やめても、その作業の結果は消さない", async () => {
  const { runner, store, id, making, runs } = await setupReserved();
  const rowId = await making();
  runs[0].fail(new Error("作れません"));
  await until(() => !runner.isBusy(id));
  store.chats.update(id, { error: "別の失敗" });
  runner.cancelReservation(id, rowId);
  assert.deepEqual([store.chats.get(id)?.status, store.chats.get(id)?.error], ["failed", "別の失敗"]);
});

test("通信が切れて再開を待つチャットを移すと、用意に入ったところで再開をやめる（つながっても、前の場所の続きを頼まない）", async () => {
  const { runner, cut, id, gates, runs, reserve, provider } = await setupReserved();
  gates[0]();
  await until(() => !runner.isBusy(id));
  cut.next = true;
  await runner.message(id, { text: "途中で切れる" });
  await until(() => runner.live(id).reconnect !== null);
  await reserve(null);
  await until(() => runs.length === 1);
  assert.equal(runner.live(id).reconnect, null);
  runs[0].finish();
  await until(() => !runner.isBusy(id));
  assert.equal(provider.calls.length, 2);
});

test("保存した形が読めない予約は、移す先を選び直さずに進めようとしたら断る（本体へ移って頼む文を送らない）", async () => {
  const { runner, store, id, approvals, providers, usage, reserve, gates, provider } = await setupReserved();
  const { id: rowId } = await reserve();
  runner.cancel(id);
  gates[0]();
  await until(() => !runner.isBusy(id));
  const box = store.outbox.get(id)!;
  store.outbox.save(id, { ...box, later: box.later.map((m) => ({ ...m, move: { ...m.move!, to: { ...m.move!.to, path: undefined as never } } })) });
  const calls = provider.calls.length;
  const next = createChatRunner({ store, approvals, providers, usage });
  const moves: string[] = [];
  next.provide({
    reservedMover: {
      plan: async (_project, _chat, body) => ({ to: { ...NEW.to, kind: "new", branch: body.to.kind === "new" ? body.to.branch : null, base: null, path: "/w", label: "x" }, from: null, carry: false }),
      run: async (_chat, move) => {
        moves.push(move.to.path ?? "本体");
        throw new Error("ここまで");
      },
      cleanup: async () => ({ note: null, done: true }),
      leave: async () => "",
    },
  });
  await assert.rejects(next.startReservation(id, rowId), /同じ内容ではやり直せません/);
  await next.startReservation(id, rowId, { fix: NEW });
  await until(() => !next.isBusy(id));
  assert.deepEqual([moves, provider.calls.length], [["/w"], calls]);
});

test("移った先を信頼していないと送らずに待ち、信頼に変わったら、押さなくても頼む文を送る", async () => {
  const { runner, project, id, making, runs, gates, row, said } = await setupReserved();
  let trusted = false;
  runner.provide({ trustGate: { checkOf: () => ({ hold: trusted ? null : { message: "信頼していません", awaits: false }, stopped: [] }) } });
  await making();
  runs[0].finish();
  await until(() => !runner.isBusy(id));
  runner.recheckTrust(project.id);
  assert.deepEqual([row()?.move.wait, row()?.move.error, said()], ["unsent", "信頼していません", ["はじめ"]]);
  trusted = true;
  runner.recheckTrust(project.id);
  await until(() => gates.length === 2);
  gates[1]();
  await until(() => !runner.isBusy(id));
  assert.deepEqual([row(), said()], [null, ["はじめ", "実装して"]]);
});

test("新しいチャットを［片付けずに外す］と、残したものの場所を、画面へ戻す内容に添える（会話はチャットと一緒に消える）", async () => {
  const { runner, store, project, runs, cleanup, gates, id: other } = await setupReserved();
  gates[0]();
  await until(() => !runner.isBusy(other));
  const { id } = store.chats.create({ project_id: project.id, provider: "claude", title: "新しい", status: "completed" });
  const { id: rowId } = runner.addReserved(id, await runner.planMove(null, project, NEW), { text: "作って" }, { from_draft: { titled: false } });
  await until(() => runs.length === 1);
  runs[0].make();
  runs[0].fail(new Error("移せません"));
  await until(() => !runner.isBusy(id));
  Object.assign(cleanup, { note: "ディスクが見つかりません", done: false });
  await assert.rejects(runner.cancelReservations([id]), /ディスクが見つかりません/);
  await runner.leaveReservation(id, rowId);
  assert.deepEqual(store.returnedDrafts.list().map(({ body }) => [body.text, body.new_chat?.leftovers]), [["作って", ["残したまま外しました（feat/x）"]]]);
});

test("作業場所の片付けが始まる・終わると、予約を進められるかを画面へ配り直す（印は状態の外にあり、出来事では配られない）", async () => {
  const { runner, bus, id, making, runs, row } = await setupReserved();
  await making();
  runs[0].fail(new Error("作れません"));
  await until(() => row()?.move.wait === "failed");
  const told: (true | undefined)[] = [];
  bus.subscribe((event) => void (event.type === "chat_live" && event.chat_id === id && told.push(event.live.queue.workplace_held)));
  const hold = runner.holdWorkplace({ roots: [], chatIds: [id] });
  assert.equal(told.at(-1), true);
  hold.release();
  assert.deepEqual([told.at(-1), row()?.move.wait], [undefined, "failed"]);
});
