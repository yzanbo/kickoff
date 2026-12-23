import assert from "node:assert/strict";
import { test } from "vitest";
import type { TaskState } from "@shared/chat/chatTask";
import type { WorktreePick } from "@shared/tasks/closing";
import type { WorktreeLoss } from "@shared/worktrees/loss";
import { branchReshowReason, closingBackOf, closingMarkOnMove, NO_CLOSING_MARK, remoteReshowReason, showsClosing, showsMarkedNotice, type WorktreeNow, worktreeReshowReason } from "./closingModel";

const NOW = "2026-12-01T00:00:00.000Z";

test("印: AI が完了確認・取消へ入ったらその時刻とチャットで付け、ほかの移し（人の移しと、AI がレビューの中断で完了へ戻ったときも）では消す", () => {
  assert.deepEqual(closingMarkOnMove("done_checking", { actor: "ai", chatId: 7, now: NOW }), { cleanup_notice_at: NOW, cleanup_notice_chat_id: 7 });
  assert.deepEqual(closingMarkOnMove("cancelled", { actor: "ai", chatId: 7, now: NOW }), { cleanup_notice_at: NOW, cleanup_notice_chat_id: 7 });
  // チャットの分からない AI の移しでも付ける（戻す先のロックは見ずに、いつでも戻せる）
  assert.deepEqual(closingMarkOnMove("cancelled", { actor: "ai", now: NOW }), { cleanup_notice_at: NOW, cleanup_notice_chat_id: null });
  for (const [to, actor] of [
    ["done_checking", "user"],
    ["cancelled", "user"],
    ["done", "ai"],
    ["implementing", "ai"],
    ["impl_review_waiting", "user"],
  ] as const) {
    assert.deepEqual(closingMarkOnMove(to, { actor, chatId: 7, now: NOW }), NO_CLOSING_MARK, `${to} ${actor}`);
  }
});

test("知らせを出すか: 完了確認は印がなくても出し、完了・取消は印のあるあいだだけ。× と［片付ける］は印の付いた知らせにだけある", () => {
  const of = (state: TaskState, at: string | null) => [showsClosing({ state, cleanup_notice_at: at }), showsMarkedNotice({ state, cleanup_notice_at: at })];
  assert.deepEqual([of("done_checking", null), of("done_checking", NOW)], [[true, false], [true, false]]);
  for (const state of ["done", "cancelled"] as const) assert.deepEqual([of(state, NOW), of(state, null)], [[true, true], [false, false]], state);
  assert.deepEqual(of("implementing", NOW), [false, false]);
});

/** 通った状態（古い順）から作る、新しい順の履歴 */
const historyOf = (...states: TaskState[]) => states.slice(1).map((to, i) => ({ from: states[i]!, to })).reverse();

test("戻す先（完了・取消の知らせ）: 最後の行がいまの状態へ移した行ならその from。印がない・ほかの状態なら履歴を読まずに null、履歴が食い違っても null", () => {
  const shown = { state: "done", cleanup_notice_at: NOW } as const;
  assert.equal(closingBackOf(shown, () => historyOf("spec_writing", "implementing", "done")), "implementing");
  assert.equal(closingBackOf({ state: "cancelled", cleanup_notice_at: NOW }, () => historyOf("spec_writing", "cancelled")), "spec_writing");
  assert.equal(closingBackOf(shown, () => historyOf("done", "implementing")), null);
  assert.equal(closingBackOf(shown, () => []), null);

  let reads = 0;
  const history = () => {
    reads += 1;
    return historyOf("implementing", "done");
  };
  assert.equal(closingBackOf({ state: "done", cleanup_notice_at: null }, history), null);
  assert.equal(closingBackOf({ state: "implementing", cleanup_notice_at: NOW }, history), null);
  assert.equal(reads, 0);
});

test("戻す先（完了確認）: 印によらず、完了・取消・完了確認・レビュー中を飛ばした前の状態。ステップ作成からは、その前の青でない状態。なければ null", () => {
  const back = (...states: TaskState[]) => closingBackOf({ state: "done_checking", cleanup_notice_at: null }, () => historyOf(...states));
  assert.equal(back("impl_review_waiting", "done_checking"), "impl_review_waiting");
  assert.equal(back("impl_waiting", "implementing", "done_checking"), "implementing");
  // 完了から片付け直す・間違えた取消を完了にする・完了確認から始めたレビューを中断した
  assert.equal(back("impl_review_fixed", "done_checking", "done", "done_checking"), "impl_review_fixed");
  assert.equal(back("impl_review_checking", "cancelled", "done_checking"), "impl_review_checking");
  assert.equal(back("impl_review_fixed", "done_checking", "impl_reviewing", "done_checking"), "impl_review_fixed");
  // ステップ作成: 前の青（実装中・レビュー中）も飛ばす
  assert.equal(back("impl_waiting", "impl_step_writing", "done_checking"), "impl_waiting");
  assert.equal(back("impl_review_checking", "implementing", "impl_review_fix_step_writing", "done_checking"), "impl_review_checking");
  assert.equal(back("implementing", "impl_step_writing", "done_checking"), null);
  assert.equal(back("cancelled", "done_checking"), null);
  assert.equal(back("done_checking"), null);
});

const n = (count: number) => ({ ok: true as const, count });
const loss = (patch: Partial<WorktreeLoss> = {}): WorktreeLoss => ({ tip: "a", detached: false, changes: n(0), unpushed: n(0), only_here: n(0), has_remote: true, pushed: true, ...patch });
const pick = (patch: Partial<WorktreePick> = {}): WorktreePick => ({ kind: "worktree", path: "/w/feat", branch: "feat", folder: "present", delete_branch: false, delete_remote: null, seen: loss(), down_volumes: false, drop_db_connections: false, close_terminals: false, ...patch });

test("出し直す理由（ワークツリー）: もうない・ブランチかフォルダの様子が変わった・ほかで使い始めた・ディスクが見えない・ロックされた・数えられない・失うものが増えた。変わっていなければ消してよい", () => {
  const now = (row: Partial<WorktreeNow["worktree"]> = {}, patch: Partial<WorktreeNow> = {}): WorktreeNow => ({
    worktree: { path: "/w/feat", branch: "feat", locked: false, ...row },
    folder: "present",
    missing_volume: null,
    remains: true,
    loss: loss(),
    ...patch,
  });
  const reason = (at: WorktreeNow | null) => worktreeReshowReason(pick(), at) ?? "";
  assert.equal(worktreeReshowReason(pick(), now()), null);
  assert.match(reason(null), /もうありません/);
  assert.match(reason(now({ branch: "other" })), /ブランチが変わりました/);
  assert.match(reason(now({}, { folder: "missing" })), /フォルダの様子が変わりました/);
  assert.match(reason(now({}, { remains: false })), /いまは片付けられません/);
  assert.match(reason(now({}, { missing_volume: "USB" })), /「USB」が見えません/);
  assert.match(reason(now({ locked: true })), /ロック/);
  assert.match(reason(now({}, { loss: loss({ changes: { ok: false, reason: "だめ" } }) })), /調べられませんでした: だめ/);
  assert.match(reason(now({}, { loss: loss({ changes: n(1) }) })), /増えました/);
});

test("出し直す理由（ブランチ）: もう残っていない・数えられない・先が変わって失うものが増えた", () => {
  const branch = { kind: "branch", branch: "feat", delete_remote: null, seen: loss() } as const;
  assert.equal(branchReshowReason(branch, loss()), null);
  assert.match(branchReshowReason(branch, null) ?? "", /もう残っていないか、ほかで使われています/);
  assert.match(branchReshowReason(branch, loss({ only_here: { ok: false, reason: "だめ" } })) ?? "", /ブランチ「feat」に失うものがあるか調べられませんでした: だめ/);
  assert.match(branchReshowReason(branch, loss({ tip: "b", only_here: n(1) })) ?? "", /増えました/);
});

test("出し直す理由（GitHub 側だけのブランチ）: 手元に同じ名前のブランチができるなどして、残ったものとして選ばれなくなった", () => {
  const remote = { kind: "remote_branch", request: { target: { remote: "origin", branch: "feat" }, seen_tip: "a" } } as const;
  assert.equal(remoteReshowReason(remote, true), null);
  assert.match(remoteReshowReason(remote, false) ?? "", /GitHub 側のブランチ「feat」は、いまは片付けられません/);
});
