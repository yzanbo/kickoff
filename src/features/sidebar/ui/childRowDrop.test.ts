import assert from "node:assert/strict";
import { test } from "vitest";
import { makeChat } from "@shared/chat/testing";
import { childRowDrop, childRowsDrop, inRowOrder, MIXED_CHILD_REASON, MIXED_FAMILY_REASON } from "./childRowDrop";
import { childRowsOf } from "./childRowsModel";

// 根 1 → 子 2 → 孫 3 → ひ孫 4、根 1 の下の子 5（兄弟）→ 孫 10、根 1 の下のアーカイブ済みの子 11 → アーカイブ済みの孫 12 → ひ孫 13、
// ほかの家系の 6・固定の 7・アーカイブ済みの 8・ほかのプロジェクトの 9、ほかの家系の根 14 → 子 15・固定した子 16
const chats = [
  makeChat(1),
  makeChat(2, { parent_chat_id: 1 }),
  makeChat(3, { parent_chat_id: 2 }),
  makeChat(4, { parent_chat_id: 3 }),
  makeChat(5, { parent_chat_id: 1 }),
  makeChat(6),
  makeChat(7, { pinned: true }),
  makeChat(8, { archived_at: "2026-11-14T00:00:00Z" }),
  makeChat(9, { project_id: 2 }),
  makeChat(10, { parent_chat_id: 5 }),
  makeChat(11, { parent_chat_id: 1, archived_at: "2026-11-14T00:00:00Z" }),
  makeChat(12, { parent_chat_id: 11, archived_at: "2026-11-13T00:00:00Z" }),
  makeChat(13, { parent_chat_id: 12 }),
  makeChat(14),
  makeChat(15, { parent_chat_id: 14 }),
  makeChat(16, { parent_chat_id: 14, pinned: true }),
];
const lookup = (id: number) => chats.find((c) => c.id === id);
const drop = (dragged: number, target: number, flat = true) => childRowDrop(lookup(dragged)!, lookup(target)!, lookup, flat);

test("childRowDrop: 先祖の行（いまの親より上）なら into、同じ家系のほかの行は block", () => {
  assert.equal(drop(4, 1), "into");
  assert.equal(drop(4, 2), "into");
  assert.equal(drop(4, 3), "block"); // いまの親
  assert.equal(drop(4, 4), "block"); // 自分
  assert.equal(drop(3, 5), "block"); // 親の兄弟
  assert.equal(drop(2, 4), "block"); // 自分の子孫
  assert.equal(drop(2, 1), "block"); // 子の親 = 根
});

test("childRowDrop: ほかの家系の親のない行は、まとめないときだけ between（固定が違う・アーカイブ済み・ほかのプロジェクトの行は受けない）", () => {
  assert.equal(drop(3, 6), "between");
  assert.equal(drop(3, 6, false), null);
  assert.equal(drop(3, 7), null);
  // 固定した子は、固定した行の間だけ（固定していない行の間へ落としても、そこでなく「固定」に並ぶ）
  assert.equal(drop(16, 7), "between");
  assert.equal(drop(16, 6), null);
  assert.equal(drop(3, 8), null);
  assert.equal(drop(3, 9), null);
  // 親のないチャットのドラッグは扱わない（いつもの並べ替え）
  assert.equal(drop(6, 1), null);
});

// 作業中で親から外せないもの
const busy = new Set<number>();
const many = (dragged: number[], target: number, flat = true) =>
  childRowsDrop(dragged.map((id) => lookup(id)!), lookup(target)!, lookup, flat, (c) => (busy.has(c.id) ? "作業中の子チャットは親から外せません" : null));
const idsOf = (v: ReturnType<typeof many>) => (v?.kind === "into" ? { kind: v.kind, ids: v.chats.map((c) => c.id), note: v.note } : v);
/** 行の間へ落とすときに、外すもの・一緒に戻すもの・除いたものの知らせ */
const betweenOf = (v: ReturnType<typeof many>) => (v?.kind === "between" ? [v.chats.map((c) => c.id), v.along.map((c) => c.id), v.note] : v);
/** ids を作業中にして fn を確かめる */
const whileBusy = (ids: number[], fn: () => void) => {
  ids.forEach((id) => busy.add(id));
  try {
    fn();
  } finally {
    busy.clear();
  }
};

test("childRowsDrop: 全部が重ねた行の子孫なら、まとめてその行の子に上げる（もう直接の子は動かさない・先祖と一緒の子は先祖についていく）", () => {
  assert.deepEqual(idsOf(many([3, 10], 1)), { kind: "into", ids: [3, 10], note: null });
  // 10 は親の 5 についていき、5 はもう 1 の直接の子なので動かさない
  assert.deepEqual(idsOf(many([3, 5, 10], 1)), { kind: "into", ids: [3], note: null });
  // 先祖と一緒に選んだ子は数えないので 1 つのとき（childRowDrop）と同じ
  assert.deepEqual(idsOf(many([4, 3], 1)), { kind: "into", ids: [3], note: null });
  assert.deepEqual(many([3, 4], 2), { kind: "block", reason: null });
  // 全部がもう直接の子なら黙って落とせない
  assert.deepEqual(many([2, 5], 1), { kind: "block", reason: null });
});

test("childRowsDrop: まとめないときの行の間へは、いちばん上のものを外す。一緒に運んだその下のものは、アーカイブ済みのものだけを一緒に戻す（ほかはついていく）", () => {
  assert.deepEqual(betweenOf(many([2, 3], 6)), [[2], [], null]);
  assert.deepEqual(betweenOf(many([12, 13, 11], 6)), [[11], [12], null]);
  assert.deepEqual(betweenOf(many([12], 6)), [[12], [], null]);
});

test("childRowsDrop: 子チャットだけの複数は、親が違っていても、まとめないときの行の間へまとめて外す（固定が違う行・固定が混ざったもの・まとめるときは受けない）", () => {
  assert.deepEqual(betweenOf(many([3, 15], 6)), [[3, 15], [], null]);
  assert.deepEqual(betweenOf(many([15, 11, 12], 6)), [[15, 11], [12], null]);
  assert.equal(many([3, 15], 6, false), null);
  assert.equal(many([3, 15], 7), null);
  assert.equal(many([3, 15], 8), null);
  assert.equal(many([3, 16], 6), null);
  assert.equal(many([3, 16], 7), null);
});

test("childRowsDrop: 作業中のものは除いて知らせ、全部がそうなら落とせない", () => {
  whileBusy([10], () => {
    assert.deepEqual(idsOf(many([3, 10], 1)), { kind: "into", ids: [3], note: "作業中の 1 件は移しません" });
    assert.deepEqual(many([2, 10], 1), { kind: "block", reason: "作業中の子チャットは親から外せません" });
    assert.deepEqual(betweenOf(many([10, 15], 6)), [[15], [], "作業中の 1 件は移しません"]);
  });
  // 除いたものの下のアーカイブ済みは、戻さない
  whileBusy([11], () => assert.deepEqual(betweenOf(many([11, 12, 15], 6)), [[15], [], "作業中の 1 件は移しません"]));
  whileBusy([3, 15], () => assert.deepEqual(many([3, 15], 6), { kind: "block", reason: "作業中の 2 件は移せません" }));
});

test("childRowsDrop: 1 件でも、作業中なら先祖の行・行の間へ落とせず、理由を出す（いまの親などの行は、いつもどおり黙って落とせない）", () => {
  whileBusy([3], () => {
    const blocked = { kind: "block", reason: "作業中の子チャットは親から外せません" };
    assert.deepEqual([many([3], 1), many([3], 6), many([3, 4], 1)], [blocked, blocked, blocked]);
    assert.deepEqual(many([3], 2), { kind: "block", reason: null });
    assert.equal(many([3], 6, false), null);
  });
});

test("childRowsDrop: ほかの家系が混ざれば落とせない。子チャットがない・関係のない家系の行・ほかのプロジェクトは受けない", () => {
  assert.deepEqual(many([3, 6], 1), { kind: "block", reason: MIXED_FAMILY_REASON });
  assert.equal(many([3, 10], 7), null);
  assert.equal(many([6, 7], 1), null);
  assert.equal(many([3, 9], 1), null);
});

test("childRowsDrop: 親のないチャットと子チャットを一緒に、まとめないときの行の間へは落とせず、理由を出す（アーカイブ済みが混ざれば、外側の戻す落とし先に任せる）", () => {
  const blocked = { kind: "block", reason: MIXED_CHILD_REASON };
  assert.deepEqual([many([14, 3], 6), many([3, 7], 6), many([14, 3], 7)], [blocked, blocked, blocked]);
  assert.equal(many([14, 3], 6, false), null);
  assert.equal(many([14, 11], 6), null);
  assert.equal(many([14, 3], 8), null);
  // 先祖も一緒に選んだ子は先祖についていくので、親のないチャットだけを運んだのと同じ
  assert.equal(many([14, 15], 6), null);
});

test("inRowOrder: 親の並びの順 → 同じ親の下は子の行（childRowsOf）と同じ順にそろえる（つかんだ順・選んだ順によらない）", () => {
  const family = [
    makeChat(1),
    makeChat(2, { parent_chat_id: 1, active_at: "2026-11-01T00:00:00Z" }),
    makeChat(3, { parent_chat_id: 2 }),
    makeChat(4, { parent_chat_id: 1, active_at: "2026-11-03T00:00:00Z", archived_at: "2026-11-03T00:00:00Z" }),
    makeChat(5, { parent_chat_id: 1, active_at: "2026-11-02T00:00:00Z" }),
    makeChat(14),
    makeChat(15, { parent_chat_id: 14 }),
    // 親を読み込んでいない子は、いちばん後ろ
    makeChat(21, { parent_chat_id: 20 }),
  ];
  const of = (id: number) => family.find((c) => c.id === id);
  const order = (ids: number[], ...picked: number[]) => inRowOrder(picked.map((id) => of(id)!), ids, of).map((c) => c.id);
  const kids = [of(4)!, of(5)!, of(2)!]; // 店の並び（最後に動いた順）
  const rows = childRowsOf(of(1)!, new Map([[1, kids]]), (c) => c.id, null)!;
  assert.deepEqual(order([14, 1], 4, 2, 5), [...rows.rows, ...rows.archived.rows]);
  assert.deepEqual(order([14, 1], 21, 4, 3, 15, 5), [15, 5, 3, 4, 21]);
  assert.deepEqual(order([1, 14], 21, 4, 3, 15, 5), [5, 3, 4, 15, 21]);
});
