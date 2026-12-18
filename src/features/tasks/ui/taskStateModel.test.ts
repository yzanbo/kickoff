import assert from "node:assert/strict";
import { test } from "vitest";
import { makeChat } from "@shared/chat/testing";
import { makeWorktree } from "@shared/foundation/testing/data";
import type { TaskLock } from "@shared/tasks/lock";
import { makeTaskSummary } from "@shared/tasks/testing";
import {
  allStepsChecked,
  closingChecksOf,
  fixBadgeLabel,
  closingChoicesOf,
  closingPicksOf,
  doneConfirmOf,
  firstLine,
  moveLockOf,
  remainingWorktrees,
  stateActionsOf,
  stateMenuOf,
} from "./taskStateModel";

const actions = (patch: Parameters<typeof makeTaskSummary>[1]) => stateActionsOf(makeTaskSummary(1, patch)).map((a) => [a.kind, a.to, a.label, a.disabled]);
const AI = "AI に頼むと入ります";
const lockOf = (kind: TaskLock["kind"], hasQueue = false): TaskLock => ({ kind, chat_id: 7, chat_name: "実装", has_queue: hasQueue });

test("状態を移す操作: いまの状態のほかのすべてを、進める先は流れの順・戻す先は近い順に並べ、取消を最後に置く。AI の番（青）は押せない", () => {
  assert.deepEqual(actions({ state: "impl_review_checking" }), [
    ["move", "impl_review_fix_step_writing", "実装後レビュー修正ステップ作成にする", AI],
    ["move", "impl_review_fixing", "実装後レビュー修正中にする", AI],
    ["move", "impl_review_fixed", "実装後レビュー修正済みにする", null],
    ["done", "done", "完了にする…", null],
    ["move", "impl_reviewing", "実装後レビュー中に戻す", AI],
    ["move", "impl_review_waiting", "実装後レビュー待ちに戻す", null],
    ["move", "implementing", "実装中に戻す", AI],
    ["move", "impl_step_writing", "実装ステップ作成に戻す", AI],
    ["move", "impl_waiting", "実装待ちに戻す", null],
    ["move", "spec_review_fixed", "仕様レビュー修正済みに戻す", null],
    ["move", "spec_review_fixing", "仕様レビュー修正中に戻す", AI],
    ["move", "spec_review_checking", "仕様レビュー確認に戻す", null],
    ["move", "spec_reviewing", "仕様レビュー中に戻す", AI],
    ["move", "spec_writing", "仕様作成に戻す", null],
    ["cancel", "cancelled", "取消にする…", null],
  ]);
  // 仕様作成から実装待ちへも、ステップの有無によらず、そのまま移す（確定は実装中に入ったときにコアがする）
  const fromSpec = actions({ state: "spec_writing", steps_total: 0 });
  assert.deepEqual(fromSpec.slice(0, 6), [
    ["move", "spec_reviewing", "仕様レビュー中にする", AI],
    ["move", "spec_review_checking", "仕様レビュー確認にする", null],
    ["move", "spec_review_fixing", "仕様レビュー修正中にする", AI],
    ["move", "spec_review_fixed", "仕様レビュー修正済みにする", null],
    ["move", "impl_waiting", "実装待ちにする", null],
    ["move", "impl_step_writing", "実装ステップ作成にする", AI],
  ]);
  assert.equal(fromSpec.length, 15);
  assert.deepEqual(actions({ state: "spec_review_fixed" }).find((a) => a[1] === "impl_waiting"), ["move", "impl_waiting", "実装待ちにする", null]);
  // 完了は未対応の指摘が残っていても、再レビューの前でも押せる。完了・取消からはどこへでも戻せる
  assert.deepEqual(actions({ state: "impl_review_fixed", open_findings_count: 2 }).find((a) => a[1] === "done"), ["done", "done", "完了にする…", null]);
  const fromDone = actions({ state: "done" });
  assert.deepEqual(fromDone.at(0), ["move", "impl_review_fixed", "実装後レビュー修正済みに戻す", null]);
  assert.deepEqual(fromDone.at(-1), ["cancel", "cancelled", "取消にする…", null]);
  const fromCancelled = actions({ state: "cancelled" });
  assert.deepEqual(fromCancelled.at(0), ["done", "done", "完了にする…", null]);
  assert.deepEqual(fromCancelled.at(-1), ["move", "spec_writing", "仕様作成に戻す", null]);
  assert.equal(fromCancelled.length, 15);
  assert.ok(fromCancelled.every((a) => a[0] !== "cancel"));
});

test("状態を移す操作: レビュー中は「終えて確認にする」（メニュー）と「中断して戻す」（元に戻す）だけ。回が始まる前は中断だけ", () => {
  const exits = (patch: Parameters<typeof makeTaskSummary>[1]) => stateActionsOf(makeTaskSummary(1, patch)).map((a) => [a.to, a.label, a.via]);
  assert.deepEqual(exits({ state: "impl_reviewing", review_started: true, review_back_state: "impl_review_fixed" }), [
    ["impl_review_checking", "レビューを終えて、実装後レビュー確認にする", "menu"],
    ["impl_review_fixed", "レビューを中断して、実装後レビュー修正済みに戻す", "undo"],
  ]);
  // 回が始まる前は終える回がないので、中断だけ。戻る先が分からなければ流れの 1 つ前
  assert.deepEqual(exits({ state: "spec_reviewing", review_started: false, review_back_state: null }), [["spec_writing", "レビューを中断して、仕様作成に戻す", "undo"]]);
});

test("状態のメニュー: ロック中は項目を出さずに作業中のチャットの知らせだけ（レビュー中の「終える」「中断して戻す」も出さない）。ロックしていなければ移す操作", () => {
  assert.deepEqual(stateMenuOf(makeTaskSummary(1, { state: "implementing", lock: lockOf("busy") })), {
    kind: "locked",
    notice: "チャット「実装」で AI が作業中です。止めてから移せます",
  });
  const reviewing = makeTaskSummary(1, { state: "impl_reviewing", review_started: true, review_back_state: "impl_review_waiting", lock: lockOf("answer_waiting") });
  assert.deepEqual(stateMenuOf(reviewing), { kind: "locked", notice: "チャット「実装」の AI が返事を待っています。止めると移せます（答えると作業が続きます）" });
  // ロックが外れたら、いつもの移す操作（レビュー中なら終える・中断して戻す）
  const free = { ...reviewing, lock: null };
  assert.deepEqual(stateMenuOf(free), { kind: "actions", actions: stateActionsOf(free) });
  assert.deepEqual(
    stateActionsOf(free).map((a) => a.to),
    ["impl_review_checking", "impl_review_waiting"],
  );
});

test("人が移せない理由: ロック中は人が状態を移すときの知らせ（知らせのボタンも押せない）。移す操作の一覧はロックで変えない", () => {
  const locked = makeTaskSummary(1, { state: "implementing", steps_total: 2, steps_checked: 2, lock: lockOf("queued") });
  assert.equal(moveLockOf(locked), "チャット「実装」の送信待ちに入っています。送信待ちから消すと移せます");
  assert.equal(moveLockOf(makeTaskSummary(1, { state: "implementing", lock: lockOf("busy", true) })), "チャット「実装」で AI が作業中です。送信待ちを止めてから止めると移せます");
  assert.equal(moveLockOf(makeTaskSummary(1, { state: "implementing" })), null);
  // 知らせのボタンは、ロック中も同じ移す先を引いて押せないボタンにする
  assert.deepEqual(stateActionsOf(locked), stateActionsOf({ ...locked, lock: null }));
  assert.equal(allStepsChecked(locked), true);
});

test("完了にする確かめ: チェックのないステップが残っていれば数を添える", () => {
  assert.deepEqual(doneConfirmOf(makeTaskSummary(63, { name: "一覧", steps_total: 5, steps_checked: 3 })), {
    title: "「0063 一覧」を完了にしますか？",
    message: "チェックのないステップが 2 個あります。",
  });
  assert.equal(doneConfirmOf(makeTaskSummary(63, { steps_total: 2, steps_checked: 2 })).message, undefined);
});

test("実装後レビュー待ちにしますか？の知らせ: 実装中で、ステップが全部チェック済みのときだけ", () => {
  assert.equal(allStepsChecked(makeTaskSummary(1, { state: "implementing", steps_total: 2, steps_checked: 2 })), true);
  assert.equal(allStepsChecked(makeTaskSummary(1, { state: "implementing", steps_total: 2, steps_checked: 1 })), false);
  assert.equal(allStepsChecked(makeTaskSummary(1, { state: "implementing", steps_total: 0, steps_checked: 0 })), false);
  assert.equal(allStepsChecked(makeTaskSummary(1, { state: "impl_waiting", steps_total: 1, steps_checked: 1 })), false);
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
