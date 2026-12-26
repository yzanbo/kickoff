import assert from "node:assert/strict";
import { test } from "vitest";
import { makeQueuedMessage } from "@shared/chat/testing";
import { newReservation } from "@shared/chat/reservation";
import type { QueueActions } from "./queueContext";
import { askHandlersOf, mergeAllBlock, queuedRowSendLabel, selectionCapsOf } from "./queueOps";

const gate = { kind: "task_review", label: "タスク 0116 のレビュー", payload: { project_id: 1, task_number: 116 } };

test("queuedRowSendLabel: 作業中のゲート付き行は途中差し込みでなく予約文言を返す", () => {
  const normal = makeQueuedMessage("n1", { text: "通常" });
  const gated = makeQueuedMessage("g1", { text: "レビュー", gate });
  const compact = makeQueuedMessage("c1", { text: "", compact: true });
  const look = { sendBusy: "終わったらすぐ圧縮", sendIdle: "いますぐ圧縮" };

  assert.equal(queuedRowSendLabel(normal, true, null), "いま送る（作業は止めない）");
  assert.equal(queuedRowSendLabel(normal, false, null), "いますぐ送る");
  assert.equal(queuedRowSendLabel(gated, true, null), "終わったらすぐ送る");
  assert.equal(queuedRowSendLabel(gated, false, null), "いますぐ送る");
  assert.equal(queuedRowSendLabel(compact, true, look), "終わったらすぐ圧縮");
});

test("selectionCapsOf: まとめる・まとめて送るは通常メッセージが 2 件以上のときのみ有効になる", () => {
  const m1 = makeQueuedMessage("m1", { text: "a" });
  const m2 = makeQueuedMessage("m2", { text: "b" });
  const g1 = makeQueuedMessage("g1", { text: "review", gate });
  const c1 = makeQueuedMessage("c1", { text: "", compact: true });
  const all = [m1, g1, m2, c1];

  // 通常 1 + ゲート 1: 結合もまとめて送るも不可
  assert.deepEqual(selectionCapsOf(all, ["m1", "g1"]), {
    total: 2,
    normalCount: 1,
    editableCount: 2,
    canMerge: false,
    canSendTogether: false,
  });
  // 通常 2 + ゲート 1: 通常 2 件があるので結合・まとめて送るが有効
  assert.deepEqual(selectionCapsOf(all, ["m1", "g1", "m2"]), {
    total: 3,
    normalCount: 2,
    editableCount: 3,
    canMerge: true,
    canSendTogether: true,
  });
  // ゲート 1 + 圧縮 1: 書き直し可 1、結合・まとめて送る不可
  assert.deepEqual(selectionCapsOf(all, ["g1", "c1"]), {
    total: 2,
    normalCount: 0,
    editableCount: 1,
    canMerge: false,
    canSendTogether: false,
  });
});

test("askHandlersOf: ゲート行単独は別のチャットで聞くを出さず、複数選択時は通常行だけを抽出する", () => {
  const m1 = makeQueuedMessage("m1", { text: "a" });
  const g1 = makeQueuedMessage("g1", { text: "review", gate });
  const askedIds: string[][] = [];
  let cleared = 0;

  const q = {
    view: { messages: [m1, g1], stops: [], paused: false },
    selection: { selected: ["m1", "g1"], clearSelection: () => { cleared++; } },
    ask: {
      newChat: (ids: string[]) => askedIds.push(ids),
    },
  } as unknown as QueueActions;

  // g1 と m1 を複数選択して g1 上で右クリック → 通常行 m1 のみ対象
  const multi = askHandlersOf(q, "g1");
  assert.ok(multi?.newChat);
  multi.newChat(false);
  assert.deepEqual(askedIds, [["m1"]]);
  assert.equal(cleared, 1);

  // g1 単独の場合は undefined（メニュー非表示）
  const singleQ = {
    ...q,
    selection: { selected: [], clearSelection: () => undefined },
  } as unknown as QueueActions;
  assert.equal(askHandlersOf(singleQ, "g1"), undefined);
  assert.ok(askHandlersOf(singleQ, "m1")?.newChat);
});

test("作業場所を移す予約は、書き直す・まとめる・別のチャットで聞くのどれにも入れない", () => {
  const m1 = makeQueuedMessage("m1");
  const m2 = makeQueuedMessage("m2");
  const reserved = { ...makeQueuedMessage("r1"), move: newReservation({ to: { kind: "main", branch: null, base: null, path: null, label: "本体" }, from: "/wt", carry: false, new_chat: false, move_only: false }) };
  const caps = selectionCapsOf([m1, reserved, m2], [m1.id, reserved.id, m2.id]);
  assert.deepEqual([caps.editableCount, caps.normalCount, caps.canMerge], [2, 2, true]);
  assert.match(mergeAllBlock([m1, reserved]) ?? "", /予約/);
  assert.match(mergeAllBlock([m1, makeQueuedMessage("g1", { gate })]) ?? "", /タスクの依頼/);
  assert.equal(mergeAllBlock([m1, m2]), null);
});
