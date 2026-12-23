import assert from "node:assert/strict";
import { test } from "vitest";
import { makeChat } from "@shared/chat/testing";
import { childRowDrop, childRowsDrop, MIXED_FAMILY_REASON } from "./childRowDrop";

// 根 1 → 子 2 → 孫 3 → ひ孫 4、根 1 の下の子 5（兄弟）→ 孫 10、根 1 の下のアーカイブ済みの子 11 → アーカイブ済みの孫 12 → ひ孫 13、
// ほかの家系の 6・固定の 7・アーカイブ済みの 8・ほかのプロジェクトの 9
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

test("childRowDrop: ほかの家系の親のない行は、まとめないときだけ between（固定・アーカイブ済み・ほかのプロジェクトは受けない）", () => {
  assert.equal(drop(3, 6), "between");
  assert.equal(drop(3, 6, false), null);
  assert.equal(drop(3, 7), null);
  assert.equal(drop(3, 8), null);
  assert.equal(drop(3, 9), null);
  // 親のないチャットのドラッグは扱わない（いつもの並べ替え）
  assert.equal(drop(6, 1), null);
});

// 作業中で親から外せないもの
const busy = new Set<number>();
const many = (dragged: number[], target: number) =>
  childRowsDrop(dragged.map((id) => lookup(id)!), lookup(target)!, lookup, true, (c) => (busy.has(c.id) ? "作業中の子チャットは親から外せません" : null));
const idsOf = (v: ReturnType<typeof many>) => (v?.kind === "into" ? { kind: v.kind, ids: v.chats.map((c) => c.id), note: v.note } : v);
/** 行の間へ落とすときに、外すもの（1 件）と、一緒に戻すもの */
const betweenOf = (v: ReturnType<typeof many>) => (v?.kind === "between" ? [v.chat.id, v.along.map((c) => c.id)] : v);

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

test("childRowsDrop: まとめないときの行の間へは、いちばん上の 1 件を外す。一緒に運んだその下のものは、アーカイブ済みのものだけを一緒に戻す（ほかはついていく）", () => {
  assert.deepEqual(betweenOf(many([2, 3], 6)), [2, []]);
  assert.deepEqual(betweenOf(many([12, 13, 11], 6)), [11, [12]]);
  assert.deepEqual(betweenOf(many([12], 6)), [12, []]);
});

test("childRowsDrop: 作業中のものは除いて知らせ、全部がそうなら落とせない", () => {
  busy.add(10);
  try {
    assert.deepEqual(idsOf(many([3, 10], 1)), { kind: "into", ids: [3], note: "作業中の 1 件は移しません" });
    assert.deepEqual(many([2, 10], 1), { kind: "block", reason: "作業中の子チャットは親から外せません" });
  } finally {
    busy.clear();
  }
});

test("childRowsDrop: ほかの家系が混ざれば落とせない。子チャットがない・関係のない家系の行・ほかのプロジェクトは受けない", () => {
  assert.deepEqual(many([3, 6], 1), { kind: "block", reason: MIXED_FAMILY_REASON });
  assert.equal(many([3, 10], 7), null);
  assert.equal(many([6, 7], 1), null);
  assert.equal(many([3, 9], 1), null);
});
