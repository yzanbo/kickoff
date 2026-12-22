import assert from "node:assert/strict";
import { test } from "vitest";
import { makeChat } from "@shared/chat/testing";
import { makeWorktree } from "@shared/foundation/testing/data";
import type { TaskLock } from "@shared/tasks/lock";
import { makeTaskSummary } from "@shared/tasks/testing";
import {
  closingChecksOf,
  closingChoicesOf,
  closingPicksOf,
  doneConfirmTitle,
  firstLine,
  lockChatOpenOf,
  moveLockOf,
  remainingWorktrees,
  stateActionsOf,
  stateMenuOf,
} from "./taskStateModel";

const actions = (patch: Parameters<typeof makeTaskSummary>[1]) => stateActionsOf(makeTaskSummary(1, patch)).map((a) => [a.kind, a.to, a.label, a.disabled, a.current ?? false]);
const AI = "AI に頼むと入ります";
const DONE = "完了確認の画面から完了にします";
const NOW = "いまの状態です";
const lockOf = (kind: TaskLock["kind"], hasQueue = false): TaskLock => ({ kind, chat_id: 7, chat_name: "実装", has_queue: hasQueue });

test("状態を移す操作: 全部の状態をいつも、流れの順に「〇〇にする」で並べる（前の状態も「戻す」と書き分けない）。いまの状態・AI の番（青）・完了は押せず、「…」は取消だけ", () => {
  assert.deepEqual(actions({ state: "impl_review_checking" }), [
    ["move", "spec_writing", "仕様作成にする", null, false],
    ["move", "spec_reviewing", "仕様レビュー中にする", AI, false],
    ["move", "spec_review_checking", "仕様レビュー確認にする", null, false],
    ["move", "spec_review_fixing", "仕様レビュー修正中にする", AI, false],
    ["move", "spec_review_fixed", "仕様レビュー修正済みにする", null, false],
    ["move", "impl_waiting", "実装待ちにする", null, false],
    ["move", "impl_step_writing", "実装ステップ作成にする", AI, false],
    ["move", "implementing", "実装中にする", AI, false],
    ["move", "impl_review_waiting", "実装後レビュー待ちにする", null, false],
    ["move", "impl_reviewing", "実装後レビュー中にする", AI, false],
    ["move", "impl_review_checking", "実装後レビュー確認にする", NOW, true],
    ["move", "impl_review_fix_step_writing", "実装後レビュー修正ステップ作成にする", AI, false],
    ["move", "impl_review_fixing", "実装後レビュー修正中にする", AI, false],
    ["move", "impl_review_fixed", "実装後レビュー修正済みにする", null, false],
    ["move", "done_checking", "完了確認にする", null, false],
    ["move", "done", "完了にする", DONE, false],
    ["cancel", "cancelled", "取消にする…", null, false],
  ]);
  // 青の状態がいまの状態なら、押せない理由は「いまの状態です」
  assert.deepEqual(actions({ state: "implementing" }).find((a) => a[1] === "implementing"), ["move", "implementing", "実装中にする", NOW, true]);
  // 完了・取消がいまの状態なら、その項目だけ押せない（ほかへはどこへでも移せる）
  const fromDone = actions({ state: "done" });
  assert.deepEqual(fromDone.slice(-2), [
    ["move", "done", "完了にする", NOW, true],
    ["cancel", "cancelled", "取消にする…", null, false],
  ]);
  assert.deepEqual(fromDone.at(0), ["move", "spec_writing", "仕様作成にする", null, false]);
  assert.deepEqual(actions({ state: "cancelled" }).slice(-2), [
    ["move", "done", "完了にする", DONE, false],
    ["cancel", "cancelled", "取消にする…", NOW, true],
  ]);
  // 仕様作成から実装待ちへも、ステップの有無によらず、そのまま移す（確定は実装中に入ったときにコアがする）。完了確認は未対応の指摘が残っていても押せる
  assert.deepEqual(actions({ state: "spec_writing", steps_total: 0 }).find((a) => a[1] === "impl_waiting"), ["move", "impl_waiting", "実装待ちにする", null, false]);
  assert.deepEqual(actions({ state: "impl_review_fixed", open_findings_count: 2 }).find((a) => a[1] === "done_checking"), ["move", "done_checking", "完了確認にする", null, false]);
});

test("状態のメニュー: 大グループの小見出し（仕様・実装・レビュー）で区切り、状態が 1 つの完了確認・完了・取消は見出しなしの 1 組。✓ はいまの状態だけ", () => {
  const menu = stateMenuOf(makeTaskSummary(1, { state: "impl_waiting" }));
  assert.ok(menu.kind === "actions");
  assert.deepEqual(
    menu.groups.map((g) => [g.label, g.actions.map((a) => a.to)]),
    [
      ["仕様", ["spec_writing", "spec_reviewing", "spec_review_checking", "spec_review_fixing", "spec_review_fixed"]],
      ["実装", ["impl_waiting", "impl_step_writing", "implementing"]],
      ["レビュー", ["impl_review_waiting", "impl_reviewing", "impl_review_checking", "impl_review_fix_step_writing", "impl_review_fixing", "impl_review_fixed"]],
      [null, ["done_checking", "done", "cancelled"]],
    ],
  );
  assert.deepEqual(menu.groups.flatMap((g) => g.actions.filter((a) => a.current).map((a) => a.to)), ["impl_waiting"]);
  // レビュー中は見出しなしの 2 つだけ（いまの状態の項目はない）
  const reviewing = stateMenuOf(makeTaskSummary(1, { state: "impl_reviewing", review_started: true, review_back_state: "impl_review_fixed" }));
  assert.ok(reviewing.kind === "actions");
  assert.deepEqual(
    reviewing.groups.map((g) => [g.label, g.actions.map((a) => [a.to, a.current ?? false])]),
    [
      [
        null,
        [
          ["impl_review_checking", false],
          ["impl_review_fixed", false],
        ],
      ],
    ],
  );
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

test("状態のメニュー: ロック中は移す項目を出さずに作業中のチャットの知らせと、そのチャットを開く項目だけ（レビュー中の「終える」「中断して戻す」も出さない）。ロックしていなければ移す操作", () => {
  const open = { chatId: 7, label: "チャット「実装」を開く" };
  assert.deepEqual(stateMenuOf(makeTaskSummary(1, { state: "implementing", lock: lockOf("busy") })), {
    kind: "locked",
    notice: "チャット「実装」で AI が作業中です。止めてから移せます",
    open,
  });
  const reviewing = makeTaskSummary(1, { state: "impl_reviewing", review_started: true, review_back_state: "impl_review_waiting", lock: lockOf("answer_waiting") });
  assert.deepEqual(stateMenuOf(reviewing), { kind: "locked", notice: "チャット「実装」の AI が返事を待っています。止めると移せます（答えると作業が続きます）", open });
  // ロックが外れたら、いつもの移す操作（レビュー中なら終える・中断して戻す）
  const free = { ...reviewing, lock: null };
  assert.deepEqual(stateMenuOf(free), { kind: "actions", groups: [{ label: null, actions: stateActionsOf(free) }] });
  assert.deepEqual(
    stateActionsOf(free).map((a) => a.to),
    ["impl_review_checking", "impl_review_waiting"],
  );
});

test("ロックしているチャットを開く: ID で開き、ボタンの名前は知らせと同じく長い名前を省く", () => {
  assert.deepEqual(lockChatOpenOf(lockOf("queued")), { chatId: 7, label: "チャット「実装」を開く" });
  const long = { ...lockOf("busy"), chat_id: 9, chat_name: "タスクの流れを作り直すための実装チャット" };
  assert.deepEqual(lockChatOpenOf(long), { chatId: 9, label: "チャット「タスクの流れを作り直すための実…」を開く" });
});

test("人が移せない理由: ロック中は人が状態を移すときの知らせ（知らせのボタンも押せない）。移す操作の一覧はロックで変えない", () => {
  const locked = makeTaskSummary(1, { state: "implementing", steps_total: 2, steps_checked: 2, lock: lockOf("queued") });
  assert.equal(moveLockOf(locked), "チャット「実装」の送信待ちに入っています。送信待ちから消すと移せます");
  assert.equal(moveLockOf(makeTaskSummary(1, { state: "implementing", lock: lockOf("busy", true) })), "チャット「実装」で AI が作業中です。送信待ちを止めてから止めると移せます");
  assert.equal(moveLockOf(makeTaskSummary(1, { state: "implementing" })), null);
  // 知らせのボタンは、ロック中も同じ移す先を引いて押せないボタンにする
  assert.deepEqual(stateActionsOf(locked), stateActionsOf({ ...locked, lock: null }));
});

test("完了にする確かめ: 見出しだけで、チェックのないステップが残っていても添え書きはない", () => {
  assert.equal(doneConfirmTitle(makeTaskSummary(63, { name: "一覧", steps_total: 5, steps_checked: 3 })), "「0063 一覧」を完了にしますか？");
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
  const checks = closingChecksOf(both, (w) => w.branch ?? "");
  assert.deepEqual(checks.map((c) => c.label), ["つないだチャットもアーカイブする", "続けてワークツリー「feat-a」を消す", "続けてワークツリー「feat-b」を消す"]);
  assert.equal(checks[0]?.help(), "タスクのチャット 1 件（作業中のものはアーカイブしません）。30 日たつと、ゴミ箱に入ります（その前の 7 日は「もうすぐ消えるチャット」に出ます）。");
  // 固定したものを含むなら、固定が外れることも添える（アーカイブ済みの固定は数えない）
  const pinned = closingChoicesOf([makeChat(1, { pinned: true }), makeChat(2), makeChat(3, { pinned: true, archived_at: "2026-12-01T00:00:00.000Z" })], []);
  assert.equal(closingChecksOf(pinned, (w) => w.path)[0]?.help(), "タスクのチャット 2 件（作業中のものはアーカイブしません）。固定したチャット 1 件も含みます（固定は外れます）。30 日たつと、ゴミ箱に入ります（その前の 7 日は「もうすぐ消えるチャット」に出ます）。");
  assert.equal(checks[1]?.help(), "完了にしたあと、ワークツリーを消すダイアログを出します");
  assert.deepEqual(closingPicksOf(both, [false, false, true]), { archive: false, worktrees: [worktrees[1]] });
  assert.deepEqual(closingPicksOf(both, [true]), { archive: true, worktrees: [] });

  // チャットが全部アーカイブ済みなら、ワークツリーのチェックが先頭から並ぶ
  const onlyWorktrees = { openChats: 0, pinnedChats: 0, worktrees };
  assert.equal(closingChecksOf(onlyWorktrees, (w) => w.path)[0]?.help(), "完了にしたあと、ワークツリーを消すダイアログを出します");
  assert.deepEqual(closingPicksOf(onlyWorktrees, [true, false]), { archive: false, worktrees: [worktrees[0]] });
  assert.deepEqual(closingChecksOf({ openChats: 0, pinnedChats: 0, worktrees: [] }, (w) => w.path), []);
});
