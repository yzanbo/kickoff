import assert from "node:assert/strict";
import { test } from "vitest";
import { makeChatTask } from "@shared/chat/testing";
import { makeTaskDetail, makeTaskProposal, makeTaskSummary } from "@shared/tasks/testing";
import type { ProposalPayload, TaskStep } from "@shared/tasks/types";
import {
  acceptBlock,
  closesTask,
  editStepLines,
  candidateHasPending,
  linkRowOf,
  pendingProposalsOf,
  proposalQuestion,
  proposalResultText,
  proposalsByCandidate,
  proposesDone,
  reasonDraftOf,
  restoreMove,
  withProposal,
} from "./proposalModel";

const proposal = (payload: ProposalPayload, patch: Parameters<typeof makeTaskProposal>[1] = {}) => makeTaskProposal(1, { payload, ...patch });
const step = (id: number, text: string): TaskStep => ({ id, text, checked_at: null, checked_by: null });

test("問い: 種類ごと。戻す先はいまの状態から、タスク候補は名前を入れる", () => {
  assert.equal(proposalQuestion(proposal({ kind: "done" }), makeTaskSummary(1, { state: "running" })), "完了にしますか？");
  assert.equal(proposalQuestion(proposal({ kind: "restore" }), makeTaskSummary(1, { state: "done" })), "実行中に戻しますか？");
  assert.equal(proposalQuestion(proposal({ kind: "restore" }), makeTaskSummary(1, { state: "cancelled" })), "検討中に戻しますか？");
  // 戻せない状態（合わなくなった）・タスクが届く前は、戻す先を言わない
  assert.equal(proposalQuestion(proposal({ kind: "restore" }), makeTaskSummary(1, { state: "running" })), "戻しますか？");
  assert.equal(proposalQuestion(proposal({ kind: "restore" }), null), "戻しますか？");
  const candidate = proposal({ kind: "candidate_cancel", reason: "要らない" }, { task_number: null, candidate_path: "サイドバー/幅を覚える.md" });
  assert.equal(proposalQuestion(candidate, null), "タスク候補「幅を覚える」を取消にしますか？");
  // 共通のチャットに出す、ほかのプロジェクトの確かめはプロジェクトの名前を前に付ける（タスクの確かめの問いは番号を持たないので変わらない）
  assert.equal(proposalQuestion(candidate, null, "kickoff"), "kickoff のタスク候補「幅を覚える」を取消にしますか？");
  assert.equal(proposalQuestion(proposal({ kind: "done" }), null, "kickoff"), "完了にしますか？");
});

test("押せるか: 済んだ確かめ・空の取消の理由・ステップのない「実行待ちにする」は押せない（ステップの数が分からない間は押せる）", () => {
  const cancel = proposal({ kind: "cancel", reason: "AI の下書き" });
  assert.equal(reasonDraftOf(cancel), "AI の下書き");
  assert.equal(acceptBlock(cancel, { reason: "  \n ", steps: null }), "取消の理由を書いてください");
  assert.equal(acceptBlock(cancel, { reason: "直した理由", steps: null }), null);
  assert.equal(acceptBlock(proposal({ kind: "confirm_steps" }), { reason: "", steps: 0 }), "ステップを 1 つ以上書くと実行待ちにできます");
  assert.equal(acceptBlock(proposal({ kind: "confirm_steps" }), { reason: "", steps: null }), null);
  assert.equal(acceptBlock(proposal({ kind: "done" }, { status: "stale" }), { reason: "", steps: 3 }), "済んでいます");
  assert.equal(reasonDraftOf(proposal({ kind: "done" })), "");
  // 完了・取消にする確かめだけに、アーカイブとワークツリーを添える
  assert.deepEqual([closesTask(proposal({ kind: "done" })), closesTask(cancel), closesTask(proposal({ kind: "restore" }))], [true, true, false]);
});

test("押したあとの文: 押したボタン・しない・置き換わった・合わなくなった（どの確かめかを入れる）", () => {
  assert.equal(proposalResultText(proposal({ kind: "done" }, { status: "accepted" })), "［完了にする］を押しました");
  assert.equal(proposalResultText(proposal({ kind: "cancel", reason: "r" }, { status: "rejected" })), "「取消にする」は［しない］で閉じました");
  assert.equal(proposalResultText(proposal({ kind: "done" }, { status: "replaced" })), "「完了にする」は新しい確かめに置き換わりました");
  assert.equal(proposalResultText(proposal({ kind: "restore" }, { status: "stale" })), "済んでいます（状態が変わって「戻す」は押せなくなりました）");
});

test("ステップの書き換え: 消す・書き換えるステップのいまの文（もうないステップは null）", () => {
  const p = proposal({ kind: "edit_steps", remove: [2, 9], replace: [{ id: 1, text: "新しい文" }] });
  assert.deepEqual(editStepLines(p, [step(1, "前の文"), step(2, "消す文")]), {
    remove: [
      { id: 2, text: "消す文" },
      { id: 9, text: null },
    ],
    replace: [{ id: 1, before: "前の文", after: "新しい文" }],
  });
  assert.deepEqual(editStepLines(proposal({ kind: "done" }), [step(1, "x")]), { remove: [], replace: [] });
});

test("戻す: いまの状態と戻す先（戻せない状態は null）", () => {
  assert.deepEqual(restoreMove({ state: "done" }), { from: "done", to: "running" });
  assert.deepEqual(restoreMove({ state: "cancelled" }), { from: "cancelled", to: "considering" });
  assert.equal(restoreMove({ state: "ready" }), null);
});

test("1 件の画面: まだ押されていない確かめだけを出し、押した確かめは知らせを待たずに入れ替える", () => {
  const pending = makeTaskProposal(2);
  const detail = makeTaskDetail(1, { proposals: [pending, makeTaskProposal(1, { status: "accepted" })] });
  assert.deepEqual(pendingProposalsOf(detail).map((p) => p.id), [2]);
  const after = withProposal(detail, { ...pending, status: "rejected" });
  assert.deepEqual(pendingProposalsOf(after), []);
  // 1 件の画面にない確かめは入れない（同じものを返す）
  assert.equal(withProposal(detail, makeTaskProposal(5)), detail);
  // 完了にする確かめを待っている間は、全部チェックしたときの「完了にしますか？」を重ねない
  assert.equal(proposesDone(makeTaskDetail(1, { proposals: [proposal({ kind: "done" })] })), true);
  assert.equal(proposesDone(makeTaskDetail(1, { proposals: [proposal({ kind: "done" }, { status: "rejected" }), proposal({ kind: "restore" })] })), false);
});

test("タスク候補: 押されていない確かめのある候補があるときだけ読み、まだ押されていない確かめを候補ごとに分ける（タスクの確かめは除く）", () => {
  assert.equal(candidateHasPending([{ pending_proposals: 0 }, { pending_proposals: 2 }]), true);
  assert.equal(candidateHasPending([{ pending_proposals: 0 }]), false);
  const candidate = (id: number, path: string) => makeTaskProposal(id, { task_number: null, candidate_path: path, payload: { kind: "candidate_done" } });
  const byPath = proposalsByCandidate([candidate(1, "a.md"), makeTaskProposal(2), candidate(3, "b.md"), candidate(4, "a.md"), { ...candidate(5, "c.md"), status: "accepted" }]);
  assert.deepEqual([...byPath].map(([path, list]) => [path, list.map((p) => p.id)]), [
    ["a.md", [1, 4]],
    ["b.md", [3]],
  ]);
});

test("link_chat の行: つないだタスクにいまもつながっていれば外せる（ファイルのチャットは外せない）。ほかへ移った・外れたことも分かる", () => {
  assert.deepEqual(linkRowOf({ number: 63 }, makeChatTask(63)), { action: "link", number: 63, canUnlink: true, movedTo: null, gone: false });
  assert.equal(linkRowOf({ number: 63 }, makeChatTask(63, "file"))?.canUnlink, false);
  assert.deepEqual(linkRowOf({ number: 63, action: "link" }, makeChatTask(71)), { action: "link", number: 63, canUnlink: false, movedTo: 71, gone: false });
  assert.deepEqual(linkRowOf({ number: 63 }, null), { action: "link", number: 63, canUnlink: false, movedTo: null, gone: true });
  assert.deepEqual(linkRowOf({ number: 63, action: "unlink" }, null), { action: "unlink", number: 63, canUnlink: false, movedTo: null, gone: false });
  assert.equal(linkRowOf({ number: "63" }, null), null);
});
