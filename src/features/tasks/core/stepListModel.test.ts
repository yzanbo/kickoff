import assert from "node:assert/strict";
import { test } from "vitest";
import { TASK_STATES } from "@shared/chat/chatTask";
import { makeTaskStep } from "@shared/tasks/testing";
import { addPlaceOf, aiStepBlock, listOnEnter, type ListFacts } from "./stepListModel";

const list = (id: number, kind: ListFacts["kind"], patch: Partial<ListFacts> = {}): ListFacts => ({ id, kind, created_at: `2026-12-0${id}T00:00:00.000Z`, checked: false, ...patch });

test("リストを持つのは実装ステップ作成・実装中・実装後レビュー修正ステップ作成・実装後レビュー修正中だけ（仕様の側には作らない）", () => {
  assert.deepEqual(
    TASK_STATES.filter((to) => listOnEnter(to, "spec_writing", [], null) !== null),
    ["impl_step_writing", "implementing", "impl_review_fix_step_writing", "impl_review_fixing"],
  );
});

test("ステップ作成: その種類のいちばん新しいリストにチェックがなく、いまのリストなら使い回す。チェックがある・ない・ほかの種類が新しいときは作る。確定はしない", () => {
  assert.deepEqual(listOnEnter("impl_step_writing", "impl_waiting", [], null), { list: { create: "impl" }, confirm: false });
  assert.deepEqual(listOnEnter("impl_step_writing", "impl_waiting", [list(1, "impl")], null), { list: { reuse: 1 }, confirm: false });
  assert.deepEqual(listOnEnter("impl_step_writing", "implementing", [list(1, "impl", { checked: true })], null), { list: { create: "impl" }, confirm: false });
  // いまのリストが直しなら、チェックのない前の実装のリストは使い回さない（位置を指定しない行が直しのリストに入るため）
  assert.deepEqual(listOnEnter("impl_step_writing", "impl_review_checking", [list(1, "impl"), list(2, "fix")], null), { list: { create: "impl" }, confirm: false });
  assert.deepEqual(listOnEnter("impl_review_fix_step_writing", "impl_review_checking", [list(1, "impl", { checked: true })], null), { list: { create: "fix" }, confirm: false });
  assert.deepEqual(listOnEnter("impl_review_fix_step_writing", "impl_review_fixing", [list(1, "impl"), list(2, "fix")], null), { list: { reuse: 2 }, confirm: false });
  assert.deepEqual(listOnEnter("impl_review_fix_step_writing", "impl_review_fixing", [list(1, "impl"), list(2, "fix", { checked: true })], null), {
    list: { create: "fix" },
    confirm: false,
  });
});

test("実装中: いちばん新しい実装のリストの続き（チェックがあっても。なければ作る）で、確定する", () => {
  assert.deepEqual(listOnEnter("implementing", "impl_step_writing", [list(1, "impl", { checked: true }), list(2, "impl")], null), { list: { reuse: 2 }, confirm: true });
  assert.deepEqual(listOnEnter("implementing", "impl_review_fixed", [list(1, "impl", { checked: true }), list(2, "fix")], null), { list: { reuse: 1 }, confirm: true });
  assert.deepEqual(listOnEnter("implementing", "impl_waiting", [], null), { list: { create: "impl" }, confirm: true });
});

test("修正中: 修正ステップ作成から来たらいちばん新しい直しのリスト。ほかから来たら、終えたレビューのあとに作ったものの続きで、前に作ったものなら新しく作る", () => {
  const lists = [list(1, "impl", { checked: true }), list(2, "fix", { checked: true })];
  const before = "2026-12-05T00:00:00.000Z";
  assert.deepEqual(listOnEnter("impl_review_fixing", "impl_review_fix_step_writing", lists, before), { list: { reuse: 2 }, confirm: true });
  assert.deepEqual(listOnEnter("impl_review_fixing", "impl_review_checking", lists, before), { list: { create: "fix" }, confirm: true });
  // 終えたレビューより後（同じ時刻も）に作ったリスト・終えたレビューがないときは、その続き
  assert.deepEqual(listOnEnter("impl_review_fixing", "impl_review_fixed", lists, "2026-12-01T00:00:00.000Z"), { list: { reuse: 2 }, confirm: true });
  assert.deepEqual(listOnEnter("impl_review_fixing", "impl_review_fixed", lists, "2026-12-02T00:00:00.000Z"), { list: { reuse: 2 }, confirm: true });
  assert.deepEqual(listOnEnter("impl_review_fixing", "impl_review_fixed", lists, null), { list: { reuse: 2 }, confirm: true });
  assert.deepEqual(listOnEnter("impl_review_fixing", "impl_review_checking", [list(1, "impl")], before), { list: { create: "fix" }, confirm: true });
});

test("足す位置: 完了条件にする行はいちばん下、after はその後ろ（null は先頭）、どちらでもなければ完了条件の行の上（なければいちばん下）", () => {
  assert.equal(addPlaceOf(undefined, true, 5), "end");
  assert.equal(addPlaceOf(null, false, 5), "top");
  assert.deepEqual(addPlaceOf(3, false, 5), { after: 3 });
  assert.deepEqual(addPlaceOf(undefined, false, 5), { before: 5 });
  assert.equal(addPlaceOf(undefined, false, null), "end");
});

test("AI が変えられないのはチェックの付いたステップだけ（どのリストのものでも。断る文は利用者に伝えるよう案内する）", () => {
  assert.equal(aiStepBlock(makeTaskStep(4, "a")), null);
  assert.equal(aiStepBlock(makeTaskStep(4, "a", { list_id: 9 })), null);
  assert.equal(
    aiStepBlock(makeTaskStep(4, "a", { checked_at: "2026-12-01T00:00:00Z", checked_by: "user" })),
    "ステップ ID 4 はチェック済みなので、AI は変えられません。誤りに気づいたら、チャットで利用者に伝えてください",
  );
});
