import assert from "node:assert/strict";
import { test } from "vitest";
import type { WorkplaceRef } from "@shared/chat/chatEvent";
import { eventSequence } from "@shared/chat/testing";
import { latestWorkplaceMove, workplaceAt, workplaceBoundaries, workplaceLabel } from "@shared/chat/workplaceBoundaries";
import { movedConversationNote, workplaceMoveLine, workplaceMoveNote } from "./workplaceMoves";

const main: WorkplaceRef = { project_id: 1, worktree_path: null, branch: "main", dir: "/repo" };
const wtA: WorkplaceRef = { project_id: 1, worktree_path: "/repo-worktrees/feat-a", branch: "feat/a", dir: "/repo-worktrees/feat-a" };
const wtB: WorkplaceRef = { project_id: 1, worktree_path: "/repo-worktrees/feat-b", branch: null, dir: "/repo-worktrees/feat-b" };

/** 本体で 1 回 → A へ移す → 1 回 → B へ移す → 1 回 */
function twoMoves() {
  const ev = eventSequence();
  const u1 = ev("user", { text: "本体で" });
  const r1 = ev("result", { status: "completed", session_id: "s1", message_id: "m1" });
  const m1 = ev("workplace_moved", { from: main, to: wtA, reason: "user", session_id: "s2", message_id: "m1" });
  const u2 = ev("user", { text: "A で" });
  const r2 = ev("result", { status: "completed", session_id: "s2", message_id: "m2" });
  const m2 = ev("workplace_moved", { from: wtA, to: wtB, reason: "ai" });
  const u3 = ev("user", { text: "B で" });
  return { events: [u1, r1, m1, u2, r2, m2, u3], u1, r1, m1, u2, r2, m2, u3 };
}

test("最後の作業場所の移動は、いちばん新しい区切り（移していなければない）", () => {
  const { events, u1, r1, m2 } = twoMoves();
  assert.equal(latestWorkplaceMove(events)?.id, m2.id);
  assert.equal(latestWorkplaceMove([u1, r1]), null);
});

test("その発言のときの作業場所は、区間ごとにそのときの場所（何度移しても）", () => {
  const { events, u1, u2, u3 } = twoMoves();
  const current = { project_id: 1, worktree_path: wtB.worktree_path };
  assert.deepEqual(workplaceAt(events, u1.id, current), { project_id: 1, worktree_path: null, moved: true });
  assert.deepEqual(workplaceAt(events, u2.id, current), { project_id: 1, worktree_path: wtA.worktree_path, moved: true });
  assert.deepEqual(workplaceAt(events, u3.id, current), { ...current, moved: false });
  // 並びが入れ替わっていても ID の順で見る（索引と末尾を重ねたもの）
  assert.deepEqual(workplaceBoundaries([...events].reverse()).map((b) => b.id), workplaceBoundaries(events).map((b) => b.id));
});

test("呼び名・区切りの 1 行・AI への知らせ", () => {
  assert.equal(workplaceLabel(main), "本体");
  assert.equal(workplaceLabel(wtA), "ワークツリー（feat/a）");
  assert.equal(workplaceLabel(wtB), "ワークツリー（feat-b）");
  assert.equal(workplaceMoveLine({ from: main, to: wtA, reason: "user", carried: true }), "作業場所を移しました: 本体 → ワークツリー（feat/a）（コミットしていない変更も持っていきました）");
  // 何を持っていったかは、一覧で見せる（多ければ残りの数）
  assert.match(workplaceMoveLine({ from: main, to: wtA, reason: "user", carried: true, carried_files: ["a.ts", "src/b.ts"] }), /持っていきました: a\.ts、src\/b\.ts）/);
  assert.match(workplaceMoveLine({ from: wtA, to: main, reason: "worktree_finished", backed_up: true }), /片付けた.*ワークツリーごとゴミ箱に入れました/);
  assert.equal(workplaceMoveLine({ from: { ...main, dir: "/old" }, to: { ...main, dir: "/new" }, reason: "folder_moved" }), "プロジェクトのフォルダを変えたので、作業フォルダが変わりました: /old → /new");
  // 別のプロジェクトへ移したときは、どちらも本体になりうるのでフォルダの名前を添える
  assert.equal(
    workplaceMoveLine({ from: main, to: { project_id: 2, worktree_path: null, branch: "main", dir: "/site" }, reason: "project_moved" }),
    "チャットを別のプロジェクトへ移したので、作業場所が変わりました: 本体（repo） → 本体（site）",
  );
  const note = workplaceMoveNote({ from: main, to: wtA, reason: "user" });
  assert.match(note, /本体（\/repo）→ ワークツリー（feat\/a）（\/repo-worktrees\/feat-a）/);
  assert.match(note, /元の場所に残っていて/);
  assert.doesNotMatch(workplaceMoveNote({ from: main, to: wtA, reason: "ai", carried: true }), /残っていて/);
});

test("移したあとの会話の文: 移しても会話を続けられる AI はそのまま続き、続けられない AI（Gemini）は新しい会話で記録を引き継ぐ", () => {
  assert.equal(movedConversationNote("claude"), "会話はそのまま続きます");
  assert.equal(movedConversationNote("codex"), "会話はそのまま続きます");
  assert.equal(movedConversationNote("gemini"), "新しい会話にして、これまでの会話の記録を引き継ぎます");
});

test("マージの決まりで入らなかった変更は、会話の 1 行と AI への知らせに挙げる（ステージが外れていなければ、そのことは書かない）", () => {
  const carry = { unresolved: [], blocked: [], unstaged: false, untaken: ["lock.txt"], backup: "abc" };
  const data = { from: main, to: wtA, reason: "user" as const, carried: true as const, carry };
  assert.match(workplaceMoveLine(data), /マージの決まり（\.gitattributes）のために入らず、移した先の中身のままのファイル: lock\.txt/);
  const note = workplaceMoveNote(data);
  assert.match(note, /入らず、移した先の中身のままです: lock\.txt。[\s\S]*git show abc:/);
  assert.doesNotMatch(note, /ステージは外れて/);
  assert.match(workplaceMoveNote({ ...data, carry: { ...carry, unstaged: true } }), /持ってきた変更は入りましたが[\s\S]*lock\.txt/);
});

test("元の場所から外せなかった新しいファイルは、会話の 1 行と AI への知らせに、両方にあることを書く", () => {
  const data = { from: main, to: wtA, reason: "user" as const, carried: true as const, copies_left: ["ro/new.txt"] };
  for (const text of [workplaceMoveLine(data), workplaceMoveNote(data)]) assert.match(text, /元の作業場所にも同じものが残っている新しいファイル: ro\/new\.txt/);
});

test("元のブランチが消えていて、予約したときの中身から作ったことは、会話の 1 行と AI への知らせに書く", () => {
  const data = { from: main, to: wtA, reason: "ai" as const, base_gone: "origin/x" };
  for (const text of [workplaceMoveLine(data), workplaceMoveNote(data)]) assert.match(text, /元のブランチ「origin\/x」は消えていたので、予約したときの中身から作りました/);
});

test("変更を持っていかなかった理由は、会話の 1 行と AI への知らせに書く。元のフォルダがなければ、元の場所に残っているとは書かない", () => {
  const data = { from: wtA, to: wtB, reason: "user" as const };
  for (const of of [workplaceMoveLine, workplaceMoveNote]) {
    assert.match(of({ ...data, carry_skipped: "moved" }), /予約したあとに作業場所が変わっていたので、コミットしていない変更は持っていきませんでした/);
    assert.match(of({ ...data, carry_skipped: "missing" }), /元の作業場所のフォルダがなくなっていたので、コミットしていない変更は持っていけませんでした/);
  }
  assert.match(workplaceMoveNote({ ...data, carry_skipped: "moved" }), /元の場所に残っていて/);
  assert.doesNotMatch(workplaceMoveNote({ ...data, carry_skipped: "missing" }), /元の場所に残っていて/);
});
