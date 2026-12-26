import assert from "node:assert/strict";
import { test } from "vitest";
import { testStore } from "@/app/core/testing/testStore";
import { EMPTY_OUTBOX, type Outbox } from "@shared/chat/outbox";
import { isUnreadableMove, newReservation, type MoveReservation } from "@shared/chat/reservation";
import { makeAttachment, makeQueuedMessage } from "@shared/chat/testing";
import { pauseOutboxes } from "./outbox";

const row = (id: string) => makeQueuedMessage(id, { options: { model: "opus" }, attachments: [makeAttachment("u1", { name: "a.png", size: 10 })], created_at: "2026-11-22T00:00:00.000Z" });

function setup() {
  const store = testStore();
  const project = store.projects.create({ name: "demo", repo_path: "/tmp/demo", provider: "claude" });
  const chat = store.chats.create({ project_id: project.id, provider: "claude", title: "A", status: "running", model: null });
  return { store, chat };
}

test("出す箱の保存: 預かり・送信待ち・線・止めておくかを丸ごと書いて読み戻し、行も線もなければ消す", () => {
  const { store, chat } = setup();
  const box: Outbox = { now: [{ ...row("h"), post_compact: true }], later: [row("a"), row("b")], stops: [1], paused: true };
  store.outbox.save(chat.id, box);
  assert.deepEqual(store.outbox.list(), [{ chatId: chat.id, box }]);
  // すべて送ったあとの線は、送信待ちが空でも残す
  store.outbox.save(chat.id, { ...EMPTY_OUTBOX, stops: [0] });
  assert.deepEqual(store.outbox.list()[0].box.stops, [0]);
  store.outbox.save(chat.id, EMPTY_OUTBOX);
  assert.deepEqual(store.outbox.list(), []);
});

test("出す箱の保存: チャットを消したら一緒に消え、もうないチャットの箱は書かない", () => {
  const { store, chat } = setup();
  store.outbox.save(chat.id, { ...EMPTY_OUTBOX, later: [row("a")] });
  assert.equal(store.outbox.list().length, 1);
  store.chats.delete(chat.id);
  assert.equal(store.outbox.list().length, 0);
  store.outbox.save(chat.id, { ...EMPTY_OUTBOX, later: [row("b")] });
  assert.equal(store.outbox.list().length, 0);
});

test("予約の一覧: 形を読めない予約があっても、移す先のある形にして返す（ほかのチャットの予約の確かめを止めない）", () => {
  const { store, chat } = setup();
  store.outbox.save(chat.id, { ...EMPTY_OUTBOX, later: [{ ...row("a"), move: { stage: "waiting", wait: null } as MoveReservation }] });
  assert.deepEqual(store.outbox.reservations().map(({ chatId, row: r }) => [chatId, isUnreadableMove(r.move), r.move.wait]), [[chat.id, true, "failed"]]);
});

test("控えに戻したあと: 送信待ちを止める。移り終えていない予約は作りかけの情報を捨てて順番待ちに戻し、移り終えた予約は段階を変えない（もう一度移そうとしないため）", () => {
  const { store, chat } = setup();
  const move = (patch: Partial<MoveReservation>): MoveReservation => ({ ...newReservation({ to: { kind: "main", branch: null, base: null, path: null, label: "本体" }, from: null, carry: false, new_chat: false, move_only: false }), work: { branch: "feat/x" }, ...patch });
  const back = (patch: Partial<MoveReservation>) => {
    store.outbox.save(chat.id, { ...EMPTY_OUTBOX, later: [{ ...row("a"), move: move(patch) }] });
    pauseOutboxes(store.db);
    const box = store.outbox.get(chat.id);
    const after = box?.later[0]?.move;
    return [box?.paused, after?.stage, after?.wait, after?.work, after?.cleanup_failed];
  };
  assert.deepEqual(back({ stage: "made", cleanup_failed: true }), [true, "waiting", "restarted", null, false], "片付ける作りかけがないので、片付けられなかった印も外す");
  assert.deepEqual(back({ stage: "moved", wait: "unsent" }), [true, "moved", "unsent", null, undefined]);
});
