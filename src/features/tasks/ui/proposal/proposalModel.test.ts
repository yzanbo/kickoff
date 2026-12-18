import assert from "node:assert/strict";
import { test } from "vitest";
import { makeChatTask } from "@shared/chat/testing";
import { makeTaskDetail, makeTaskProposal } from "@shared/tasks/testing";
import type { ProposalPayload } from "@shared/tasks/types";
import {
  acceptBlock,
  asksReason,
  candidateHasPending,
  isPressable,
  linkRowOf,
  pendingProposalsOf,
  proposalQuestion,
  proposalResultText,
  proposalsByCandidate,
  reasonDraftOf,
  withProposal,
  type PressableProposal,
} from "./proposalModel";

const proposal = (payload: ProposalPayload, patch: Parameters<typeof makeTaskProposal>[1] = {}) => makeTaskProposal(1, { payload, ...patch });
const onCandidate = { task_number: null, candidate_path: "サイドバー/幅を覚える.md" };

/** 押せるカードの確かめ（押せることを確かめて型を絞る） */
function pressable(payload: ProposalPayload, patch: Parameters<typeof makeTaskProposal>[1] = {}): PressableProposal {
  const p = proposal(payload, patch);
  assert.ok(isPressable(p), payload.kind);
  return p;
}

/** なくした種類（前に出したものを読むだけ） */
const RETIRED: ProposalPayload[] = [{ kind: "confirm_steps" }, { kind: "edit_steps", remove: [1], replace: [] }, { kind: "done" }, { kind: "cancel", reason: "r" }, { kind: "restore" }];

test("押せるか: まだ押されていない、つなぎ替え・タスク候補の完了・取消だけ押せるカードにする（なくした種類は、まだ押されていなくても結果の 1 行）", () => {
  assert.equal(isPressable(proposal({ kind: "relink_chat", chat_id: 1 })), true);
  assert.equal(isPressable(proposal({ kind: "candidate_done" }, onCandidate)), true);
  assert.equal(isPressable(proposal({ kind: "candidate_cancel", reason: "r" }, onCandidate)), true);
  assert.equal(isPressable(proposal({ kind: "relink_chat", chat_id: 1 }, { status: "accepted" })), false);
  for (const payload of RETIRED) {
    assert.equal(isPressable(proposal(payload)), false, payload.kind);
    assert.equal(isPressable(proposal(payload, { status: "stale" })), false, payload.kind);
  }
});

test("問い: 種類ごと。タスク候補は名前を入れる", () => {
  assert.equal(proposalQuestion(pressable({ kind: "relink_chat", chat_id: 1 })), "チャットをつなぎ替えますか？");
  assert.equal(proposalQuestion(pressable({ kind: "candidate_done" }, onCandidate)), "タスク候補「幅を覚える」を完了にしますか？");
  const cancel = pressable({ kind: "candidate_cancel", reason: "要らない" }, onCandidate);
  assert.equal(proposalQuestion(cancel), "タスク候補「幅を覚える」を取消にしますか？");
  // 共通のチャットに出す、ほかのプロジェクトの確かめはプロジェクトの名前を前に付ける（つなぎ替えの問いは番号を持たないので変わらない）
  assert.equal(proposalQuestion(cancel, "kickoff"), "kickoff のタスク候補「幅を覚える」を取消にしますか？");
  assert.equal(proposalQuestion(pressable({ kind: "relink_chat", chat_id: 1 }), "kickoff"), "チャットをつなぎ替えますか？");
});

test("押せない理由: 済んだ確かめ・空の取消の理由（理由の欄と AI の下書きはタスク候補の取消だけ）", () => {
  const cancel = pressable({ kind: "candidate_cancel", reason: "AI の下書き" }, onCandidate);
  assert.equal(asksReason(cancel), true);
  assert.equal(reasonDraftOf(cancel), "AI の下書き");
  assert.equal(acceptBlock(cancel, { reason: "  \n " }), "取消の理由を書いてください");
  assert.equal(acceptBlock(cancel, { reason: "直した理由" }), null);
  const relink = pressable({ kind: "relink_chat", chat_id: 1 });
  assert.equal(asksReason(relink), false);
  assert.equal(reasonDraftOf(relink), "");
  assert.equal(acceptBlock(relink, { reason: "" }), null);
  assert.equal(acceptBlock({ ...relink, status: "stale" }, { reason: "" }), "済んでいます");
});

test("押したあとの文: 押したボタン・しない・置き換わった・合わなくなった（どの確かめかを入れる）。なくした種類のまだ押されていない・済んだものは「なくなりました」", () => {
  assert.equal(proposalResultText(proposal({ kind: "relink_chat", chat_id: 1 }, { status: "accepted" })), "［つなぎ替える］を押しました");
  assert.equal(proposalResultText(proposal({ kind: "candidate_cancel", reason: "r" }, { ...onCandidate, status: "rejected" })), "「候補を取消にする」は［しない］で閉じました");
  assert.equal(proposalResultText(proposal({ kind: "relink_chat", chat_id: 1 }, { status: "replaced" })), "「つなぎ替える」は新しい確かめに置き換わりました");
  assert.equal(proposalResultText(proposal({ kind: "candidate_done" }, { ...onCandidate, status: "stale" })), "済んでいます（状態が変わって「候補を完了にする」は押せなくなりました）");
  // なくした種類: 移行で済みにしたものは、状態が変わったからではないので「なくなりました」。前に押した・閉じた記録はそのまま読む
  assert.equal(proposalResultText(proposal({ kind: "confirm_steps" }, { status: "stale" })), "済んでいます（「実装待ちにする」の確かめはなくなりました）");
  assert.equal(proposalResultText(proposal({ kind: "restore" })), "済んでいます（「戻す」の確かめはなくなりました）");
  assert.equal(proposalResultText(proposal({ kind: "done" }, { status: "accepted" })), "［完了にする］を押しました");
  assert.equal(proposalResultText(proposal({ kind: "cancel", reason: "r" }, { status: "rejected" })), "「取消にする」は［しない］で閉じました");
  assert.equal(proposalResultText(proposal({ kind: "edit_steps", remove: [], replace: [] }, { status: "replaced" })), "「ステップを変える」は新しい確かめに置き換わりました");
});

test("1 件の画面: まだ押されていない確かめだけを出し、押した確かめは知らせを待たずに入れ替える", () => {
  const pending = makeTaskProposal(2);
  const detail = makeTaskDetail(1, { proposals: [pending, makeTaskProposal(1, { status: "accepted" })] });
  assert.deepEqual(pendingProposalsOf(detail).map((p) => p.id), [2]);
  const after = withProposal(detail, { ...pending, status: "rejected" });
  assert.deepEqual(pendingProposalsOf(after), []);
  // 1 件の画面にない確かめは入れない（同じものを返す）
  assert.equal(withProposal(detail, makeTaskProposal(5)), detail);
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

test("link_chat の行: つないだタスクにいまも直につながっていれば外せる（ファイルのチャット・子チャットは外せない）。ほかへ移った・外れたことも分かる", () => {
  assert.deepEqual(linkRowOf({ number: 63 }, makeChatTask(63)), { action: "link", number: 63, canUnlink: true, movedTo: null, gone: false });
  assert.equal(linkRowOf({ number: 63 }, makeChatTask(63, "file"))?.canUnlink, false);
  assert.equal(linkRowOf({ number: 63 }, makeChatTask(63, "inherited"))?.canUnlink, false);
  assert.deepEqual(linkRowOf({ number: 63, action: "link" }, makeChatTask(71)), { action: "link", number: 63, canUnlink: false, movedTo: 71, gone: false });
  assert.deepEqual(linkRowOf({ number: 63 }, null), { action: "link", number: 63, canUnlink: false, movedTo: null, gone: true });
  assert.deepEqual(linkRowOf({ number: 63, action: "unlink" }, null), { action: "unlink", number: 63, canUnlink: false, movedTo: null, gone: false });
  assert.equal(linkRowOf({ number: "63" }, null), null);
});
