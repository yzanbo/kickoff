import assert from "node:assert/strict";
import { test } from "vitest";
import { aiToolId } from "@shared/foundation/aiToolView";
import { proposalIdOf, proposalMade, proposalMark, proposalNoteOf, TASK_TOOLS, waitsMark, waitsMarkOf } from "./tools";

test("確かめの印: 結果の文から確かめの ID を読み、印がなければ null", () => {
  assert.equal(proposalIdOf(`0063 の確かめを出しました${proposalMark(7)}`), 7);
  assert.equal(proposalIdOf("0063 を読みました"), null);
});

test("確かめを出せたか: 結果が届いていて、失敗でなく、確かめの印があるときだけ（パソコンのカードとスマホの添え書きで同じ）", () => {
  const shown = { content: `確かめを出しました${proposalMark(7)}`, is_error: false };
  assert.equal(proposalMade(shown), true);
  assert.equal(proposalMade(undefined), false);
  assert.equal(proposalMade({ ...shown, is_error: true }), false);
  assert.equal(proposalMade({ content: "出せませんでした", is_error: false }), false);
});

test("カードを出さない所の添え書き: propose_task・create_task（つなぎ替えの確かめ）で確かめを出せたときだけ（パソコンのカードと同じ条件）", () => {
  const propose = aiToolId(TASK_TOOLS.propose);
  const relink = { number: 63, kind: "relink_chat" };
  const shown = { content: `確かめを出しました${proposalMark(7)}`, is_error: false };
  assert.equal(proposalNoteOf(propose, relink, shown), "パソコンのタスクの画面で押せます");
  assert.equal(proposalNoteOf(propose, { candidate_path: "案.md", kind: "candidate_cancel" }, shown), "パソコンのタスクの画面で押せます");
  assert.equal(proposalNoteOf(aiToolId(TASK_TOOLS.create), { name: "設計" }, shown), "パソコンのタスクの画面で押せます");
  assert.equal(proposalNoteOf(aiToolId(TASK_TOOLS.create), { name: "設計" }, { content: "作りました。このチャットをこのタスクにつなぎました。", is_error: false }), null);
  // 失敗・印のない結果・ほかのツールには添えない
  assert.equal(proposalNoteOf(propose, relink, { ...shown, is_error: true }), null);
  assert.equal(proposalNoteOf(propose, relink, { content: "出せませんでした", is_error: false }), null);
  assert.equal(proposalNoteOf(aiToolId(TASK_TOOLS.read), { number: 63 }, shown), null);
  // 前に出した、なくした種類の確かめ（パソコンでも押せない「済み」）には添えない
  for (const kind of ["confirm_steps", "edit_steps", "done", "cancel", "restore"]) assert.equal(proposalNoteOf(propose, { number: 63, kind }, shown), null, kind);
});

test("edit_task の行: 状態を移すときは移す先を添える（知らない値・ほかの種類は添えない）", () => {
  const describe = TASK_TOOLS.edit.describe!;
  assert.equal(describe({ kind: "state", number: 63, state: "impl_review_fixed" }), "0063 状態を移す → 実装後レビュー修正済み");
  // 前に呼んだツールの行の古い状態は、いまの状態の名前で出す
  assert.equal(describe({ kind: "state", number: 63, state: "review_waiting" }), "0063 状態を移す → 実装後レビュー待ち");
  assert.equal(describe({ kind: "state", number: 63, state: "x" }), "0063 状態を移す");
  assert.equal(describe({ kind: "add_step", number: 63, state: "done" }), "0063 ステップを足す");
});

test("完了待ちの印: 結果の文から、プロジェクト・待つ側・新しく付いた待ちを読み、印がなければ null", () => {
  const added = { projectId: 3, number: 145, waits: [{ id: 12, number: 126 }, { id: 13, number: 143 }] };
  assert.deepEqual(waitsMarkOf(`0145 に 0126・0143 の完了待ちを付けました${waitsMark(added)}。`), added);
  assert.equal(waitsMarkOf("0145 の 0126 の完了待ちの理由を直しました。"), null);
});

test("edit_task の行: 完了待ちは相手の番号を添える（形の違う値は飛ばす）", () => {
  const describe = TASK_TOOLS.edit.describe!;
  assert.equal(describe({ kind: "add_waits", number: 145, waits: [{ number: 126, reason: "x" }, null, { number: 143 }] }), "0145 完了待ちを付ける → 0126・0143");
  assert.equal(describe({ kind: "remove_waits", number: 145, wait_numbers: [126, "x"] }), "0145 完了待ちを外す → 0126");
  assert.equal(describe({ kind: "add_waits", number: 145 }), "0145 完了待ちを付ける");
});
