import assert from "node:assert/strict";
import { test } from "vitest";
import { makeChat } from "@shared/chat/testing";
import { makeWorktree } from "@shared/foundation/testing/data";
import { makeTaskSummary } from "@shared/tasks/testing";
import { allStepsChecked, closingChecksOf, fixBadgeLabel, closingChoicesOf, closingPicksOf, doneConfirmOf, firstLine, readyConfirmOf, remainingWorktrees, stateActionsOf } from "./taskStateModel";

const actions = (patch: Parameters<typeof makeTaskSummary>[1]) => stateActionsOf(makeTaskSummary(1, patch)).map((a) => [a.kind, a.to, a.label, a.disabled]);

test("状態を移す操作: 人が移せる先だけを、進める先は流れの順・戻す先は近い順に並べ、取消を最後に置く", () => {
  assert.deepEqual(actions({ state: "considering", steps_total: 2 }), [
    ["confirm", "ready", "実行待ちにする", null],
    ["cancel", "cancelled", "取消にする…", null],
  ]);
  assert.deepEqual(actions({ state: "ready" }), [
    ["move", "running", "実装中にする", null],
    ["cancel", "cancelled", "取消にする…", null],
  ]);
  assert.deepEqual(actions({ state: "running" }), [
    ["move", "review_waiting", "レビュー待ちにする", null],
    ["cancel", "cancelled", "取消にする…", null],
  ]);
  // 初回レビュー待ちからは、レビューを飛ばして完了にも・直すなら検討中へも
  assert.deepEqual(actions({ state: "review_waiting" }), [
    ["move", "reviewing", "レビュー中にする", null],
    ["done", "done", "完了にする…", null],
    ["move", "considering", "検討中に戻す", null],
    ["cancel", "cancelled", "取消にする…", null],
  ]);
  // 修正後のレビュー待ちは再レビューが済むまで完了を無効にする
  const afterFixDone = stateActionsOf(makeTaskSummary(1, { state: "review_waiting", needs_re_review: true })).find((a) => a.to === "done");
  assert.match(afterFixDone?.disabled ?? "", /再レビューを済ませてから完了/);
  // レビューをやめて自分で見るときは確認待ちへ
  assert.deepEqual(actions({ state: "reviewing" }), [
    ["move", "confirming", "確認待ちにする", null],
    ["cancel", "cancelled", "取消にする…", null],
  ]);
  assert.deepEqual(actions({ state: "confirming" }), [
    ["move", "review_fixing", "レビュー指摘修正中にする", "レビュー指摘欄で未対応の指摘を選んで「レビュー指摘を直す」から始めてください"],
    ["done", "done", "完了にする…", null],
    ["move", "considering", "検討中に戻す", null],
    ["cancel", "cancelled", "取消にする…", null],
  ]);
  // 未対応指摘が残る確認待ちは完了を無効にする
  const openDone = stateActionsOf(makeTaskSummary(1, { state: "confirming", open_findings_count: 2 })).find((a) => a.to === "done");
  assert.match(openDone?.disabled ?? "", /未対応のレビュー指摘が 2 件/);
  assert.deepEqual(actions({ state: "review_fixing" }), [
    ["move", "review_waiting", "レビュー待ちに戻す", null],
    ["cancel", "cancelled", "取消にする…", null],
  ]);
  // 完了からは確認待ち（もう一度見る）か検討中（直す）へ、取消からは検討中へ戻す
  assert.deepEqual(actions({ state: "done" }), [
    ["move", "confirming", "確認待ちに戻す", null],
    ["move", "considering", "検討中に戻す", null],
  ]);
  assert.deepEqual(actions({ state: "cancelled" }), [["move", "considering", "検討中に戻す", null]]);
});

test("状態を移す操作: ステップがなければ「実行待ちにする」は押せず、理由を添える", () => {
  const [confirm] = stateActionsOf(makeTaskSummary(1, { state: "considering", steps_total: 0 }));
  assert.equal(confirm?.kind, "confirm");
  assert.equal(confirm?.disabled, "実行のステップを 1 つ以上書くと実行待ちにできます");
});

test("完了にする確かめ: チェックのないステップが残っていれば数を添える", () => {
  assert.deepEqual(doneConfirmOf(makeTaskSummary(63, { name: "一覧", steps_total: 5, steps_checked: 3 })), {
    title: "「0063 一覧」を完了にしますか？",
    message: "チェックのないステップが 2 個あります。",
  });
  assert.equal(doneConfirmOf(makeTaskSummary(63, { steps_total: 2, steps_checked: 2 })).message, undefined);
});

test("レビュー待ちにしますか？の知らせ: 実行中で、ステップが全部チェック済みのときだけ", () => {
  assert.equal(allStepsChecked(makeTaskSummary(1, { state: "running", steps_total: 2, steps_checked: 2 })), true);
  assert.equal(allStepsChecked(makeTaskSummary(1, { state: "running", steps_total: 2, steps_checked: 1 })), false);
  assert.equal(allStepsChecked(makeTaskSummary(1, { state: "running", steps_total: 0, steps_checked: 0 })), false);
  assert.equal(allStepsChecked(makeTaskSummary(1, { state: "ready", steps_total: 1, steps_checked: 1 })), false);
});

test("「直し」のバッジ: 完了から戻したときだけ。2 回目から回数を添える", () => {
  assert.deepEqual([0, 1, 2, 5].map(fixBadgeLabel), [null, "直し", "直し 2", "直し 5"]);
});

test("理由の 1 行目: 空の行を飛ばし、書かれていなければ null", () => {
  assert.equal(firstLine("\n  要らなくなった  \n詳しく"), "要らなくなった");
  assert.equal(firstLine(null), null);
  assert.equal(firstLine("\n \n"), null);
});

test("残っているワークツリー: タスクのチャットが作業しているもののうち、本体・フォルダのなくなったものを除く（一覧が届く前は出さない）", () => {
  const chats = [makeChat(1, { worktree_path: "/wt/a" }), makeChat(2, { worktree_path: "/wt/gone" }), makeChat(3, { worktree_path: null }), makeChat(4, { worktree_path: "/wt/a" })];
  const worktrees = [makeWorktree("/repo", { branch: "main", main: true }), makeWorktree("/wt/a", { branch: "feat-a" }), makeWorktree("/wt/gone", { prunable: true }), makeWorktree("/wt/other")];
  assert.deepEqual(remainingWorktrees(chats, worktrees).map((w) => w.path), ["/wt/a"]);
  assert.deepEqual(remainingWorktrees(chats, undefined), []);
});

test("完了・取消のダイアログのチェック: チャットがあればアーカイブ、残っているワークツリーごとに続けて消す。選んだものはチェックの順で読む", () => {
  const worktrees = [makeWorktree("/wt/a", { branch: "feat-a" }), makeWorktree("/wt/b", { branch: "feat-b" })];
  const chats = [makeChat(1, { worktree_path: "/wt/a" }), makeChat(2, { worktree_path: "/wt/b", archived_at: "2026-12-01T00:00:00.000Z" })];
  const both = closingChoicesOf(chats, worktrees);
  assert.equal(both.openChats, 1);
  const checks = closingChecksOf(both, (w) => w.branch ?? "", true);
  assert.deepEqual(checks.map((c) => c.label), ["つないだチャットもアーカイブする", "続けてワークツリー「feat-a」を消す", "続けてワークツリー「feat-b」を消す"]);
  assert.equal(checks[0]?.help(), "タスクのチャット 1 件（作業中のものはアーカイブしません）");
  assert.equal(checks[1]?.help(), "完了にしたあと、ワークツリーを消すダイアログを出します");
  assert.deepEqual(closingPicksOf(both, [false, false, true]), { archive: false, worktrees: [worktrees[1]] });
  assert.deepEqual(closingPicksOf(both, [true]), { archive: true, worktrees: [] });

  // チャットが全部アーカイブ済みなら、ワークツリーのチェックが先頭から並ぶ（取消の文）
  const onlyWorktrees = { openChats: 0, worktrees };
  assert.equal(closingChecksOf(onlyWorktrees, (w) => w.path, false)[0]?.help(), "取消にしたあと、ワークツリーを消すダイアログを出します");
  assert.deepEqual(closingPicksOf(onlyWorktrees, [true, false]), { archive: false, worktrees: [worktrees[0]] });
  assert.deepEqual(closingChecksOf({ openChats: 0, worktrees: [] }, (w) => w.path, true), []);
});

test("readyConfirmOf: 実行待ちにする確かめに、確定すること・ステップの数を書く", () => {
  const { title, message } = readyConfirmOf(makeTaskSummary(95, { name: "流れ", steps_total: 3 }));
  assert.equal(title, "ステップを確定して実行待ちにしますか？");
  assert.match(message, /^実行のステップを確定して実行待ちにします/);
  assert.match(message, /実行のステップは 3 個です。$/);
});
