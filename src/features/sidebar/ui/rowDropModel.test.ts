import assert from "node:assert/strict";
import { test } from "vitest";
import { makeChat } from "@shared/chat/testing";
import type { DropSide } from "@/foundation/ui/lib/moveInList";
import { dropFixture } from "@/features/chatList/ui/testing";
import { MIXED_CHILD_REASON, MIXED_FAMILY_REASON } from "./childRowDrop";
import { childRowRule, MIXED_PINNED_REASON, rowRule, type RowTargetContext } from "./rowDropModel";

const { chatOf, lookup, local } = dropFixture;
// 1・5・8 は同じまとまり。保存する並び（絞り込まない・下書きなし）は 1・5・8
const scope = new Map([[1, "s"], [5, "s"], [8, "s"]]);
const at = (target: number, ids: number[] = [1, 5, 8], flatList = false): RowTargetContext => ({ chat: chatOf(target)!, order: { ids, scope }, flatList });
const row = (context: RowTargetContext, half: DropSide, ...dragged: number[]) => rowRule.plan({ context, half }, local(...dragged), lookup);

test("行の並べ替え: 動かすもののすぐ前後は unchanged（受けて外へ渡さないが、線を出さず何もしない）。変わる所は ok で、その側に線", () => {
  assert.deepEqual(row(at(8), "before", 5), { kind: "unchanged" });
  assert.deepEqual(row(at(1), "after", 5), { kind: "unchanged" });
  assert.deepEqual(row(at(8), "after", 5), { kind: "ok", plan: { kind: "move", moved: [5], side: "after" }, note: null, passOn: false, at: "after" });
});

test("行の並べ替え: 自分の行・ほかのまとまりの行は外へ渡す。離れて選んだものの間は動く（ok）", () => {
  assert.deepEqual(row(at(5), "after", 5), { kind: "pass" });
  assert.deepEqual(row(at(5), "after", 5, 6), { kind: "pass" }); // 6 は範囲にない（アーカイブ済み）
  assert.equal(row(at(5), "before", 1, 8).kind, "ok");
  assert.equal(row(at(5), "after", 1, 8).kind, "ok");
});

test("行の並べ替え: 同じまとまりの中で固定したものとしていないものが混ざっていれば、外へ渡さず理由を出す。固定したものだけ・ほかのまとまりのものが混ざれば外へ渡す", () => {
  const more = [makeChat(12, { pinned: true }), makeChat(13)];
  const find = (id: number) => more.find((c) => c.id === id) ?? chatOf(id);
  const order = { ids: [12, 1, 5, 8, 13], scope: new Map([...scope, [12, "s/pinned"], [13, "t"]]) };
  const plan = (...dragged: number[]) =>
    rowRule.plan({ context: { ...at(8), order }, half: "after" }, { kind: "chats", chats: dragged.map((id) => find(id)!), local: true }, { ...lookup, chatOf: find });
  assert.deepEqual(plan(1, 12), { kind: "blocked", reason: MIXED_PINNED_REASON });
  assert.deepEqual([plan(12), plan(1, 13), plan(1, 12, 13)], [{ kind: "pass" }, { kind: "pass" }, { kind: "pass" }]);
});

test("行の並べ替え: 変わらない所は、見えている隣でなく保存する並びで数える（絞り込みで隠れたチャットが間にあれば動く・下書きの行が間にあっても動かない）", () => {
  // 9 が絞り込みで隠れていて、5 の次に見えるのは 8。8 の前へ落とすと 9 の後ろへ動く
  const hidden = at(8, [1, 5, 9, 8]);
  assert.deepEqual(row({ ...hidden, order: { ...hidden.order, scope: new Map([...scope, [9, "s"]]) } }, "before", 5), {
    kind: "ok",
    plan: { kind: "move", moved: [5], side: "before" },
    note: null,
    passOn: false,
    at: "before",
  });
  // 5 と 8 の間に下書きの行があっても、保存する並び（下書きを含まない）では 5 のすぐ後ろが 8 なので、8 の前は変わらない
  assert.deepEqual(row(at(8), "before", 5), { kind: "unchanged" });
});

test("子チャットのドラッグ: 先祖の行（いまの親より上）は子に上げる（枠）・まとめないときの一覧の行の間は親から外して置く（線）・いまの親は黙って落とせない", () => {
  assert.deepEqual(row(at(1), "after", 3), { kind: "ok", plan: { kind: "into", chats: [chatOf(3)] }, note: null, passOn: false, at: "into" });
  assert.deepEqual(row(at(8, [1, 5, 8], true), "before", 2), {
    kind: "ok",
    plan: { kind: "between", chats: [chatOf(2)], along: [], side: "before" },
    note: null,
    passOn: false,
    at: "before",
  });
  assert.deepEqual(row(at(1), "after", 2), { kind: "ignore" });
  // まとめるとき（グループ別など）の一覧のほかの家系の行は、子の行では受けず、並べ替えの範囲でもないので外へ渡す
  assert.deepEqual(row(at(8), "after", 2), { kind: "pass" });
  // ほかの家系のものが混ざっていれば、理由を出して落とせない（行に印は出さない）
  assert.deepEqual(row(at(1), "after", 3, 8), { kind: "blocked", reason: MIXED_FAMILY_REASON });
});

test("子チャットだけの複数を、まとめないときの一覧の行の間へ: 選んだ順でなく一覧の並びのまま受けて線を出し、作業中のものは除いて知らせる。親のないチャットが混ざれば理由を出す", () => {
  const more = [makeChat(12, { parent_chat_id: 8 }), makeChat(13, { parent_chat_id: 8, status: "running" })];
  const find = (id: number) => more.find((c) => c.id === id) ?? chatOf(id);
  const flat = (...dragged: number[]) =>
    rowRule.plan({ context: at(9, [8, 1, 9], true), half: "after" }, { kind: "chats", chats: dragged.map((id) => find(id)!), local: true }, { ...lookup, chatOf: find });
  const between = (note: string | null) => ({ kind: "ok", plan: { kind: "between", chats: [find(12), find(2)], along: [], side: "after" }, note, passOn: false, at: "after" });
  assert.deepEqual(flat(2, 12), between(null));
  assert.deepEqual(flat(2, 13, 12), between("作業中の 1 件は移しません"));
  assert.deepEqual(flat(13), { kind: "blocked", reason: "作業中の子チャットは親から外せません" });
  assert.deepEqual(flat(1, 12), { kind: "blocked", reason: MIXED_CHILD_REASON });
});

test("子の行だけの行は、子チャットのドラッグだけを受ける（並べ替えはしない）", () => {
  const child = (half: DropSide, ...dragged: number[]) => childRowRule.plan({ context: at(1), half }, local(...dragged), lookup);
  assert.deepEqual(child("after", 3), { kind: "ok", plan: { kind: "into", chats: [chatOf(3)] }, note: null, passOn: false, at: "into" });
  assert.deepEqual(child("after", 8), { kind: "pass" });
  assert.deepEqual(child("after", 2), { kind: "ignore" });
});
