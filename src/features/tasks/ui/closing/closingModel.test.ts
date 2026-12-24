import assert from "node:assert/strict";
import { test } from "vitest";
import type { BranchItem, ClosingItem, ClosingPlan, WorktreeItem } from "@shared/tasks/closing";
import type { Counted, WorktreeLoss } from "@shared/worktrees/loss";
import { changesUsers, changesWorking, chatCleanupHelpOf, closingItemView, closingResultLines, NO_SELECTION, waitingNoteOf, withChoice, withExtra } from "./closingModel";
import { closingPicksOf, commitsWarningOf, countedOutOf, selectionBlockOf } from "./closingPicksModel";
import { NO_CHECKS } from "./remoteChecksModel";

const n = (count: number): Counted => ({ ok: true, count });
const loss = (patch: Partial<WorktreeLoss> = {}): WorktreeLoss => ({ tip: "a", detached: false, changes: n(0), unpushed: n(0), only_here: n(0), has_remote: true, pushed: true, ...patch });
const item = (patch: Partial<WorktreeItem> = {}): WorktreeItem => ({
  kind: "worktree",
  path: "/w/feat",
  branch: "feat",
  folder: "present",
  missing_volume: null,
  used_before: false,
  drift: "same",
  also_in: [],
  locked: false,
  working: false,
  users: [1],
  loss: loss(),
  moving_from: null,
  others: { tasks: [], chats: 0, waiting: 0 },
  extras: { compose_names: [], db_connections: [], terminals: [] },
  ...patch,
});
const left = (patch: Partial<BranchItem> = {}): BranchItem => ({ kind: "branch", branch: "old", loss: loss(), moving_from: null, drift: "same", also_in: [], ...patch });
const plan = (...items: ClosingItem[]): ClosingPlan => ({ chats: 1, pinned: 0, working: [], waiting: 0, items });
const FOLDER = withChoice(NO_SELECTION, item(), "folder");
const BOTH = withChoice(NO_SELECTION, item(), "both");

test("選択肢: はじめは「残す」。ブランチがあれば 3 択、外れていれば 2 択。ロック・作業中なら消すほうを選べず、理由を出す", () => {
  const view = closingItemView(item(), NO_SELECTION, NO_CHECKS);
  assert.deepEqual([view.title, view.choice, view.options.map((o) => o.label), view.about], ["ワークツリー「feat」", "keep", ["残す", "ワークツリーだけ消す", "ワークツリーとブランチを消す"], []]);
  const detached = closingItemView(item({ branch: null, loss: loss({ detached: true }) }), NO_SELECTION, NO_CHECKS);
  assert.deepEqual(detached.options.map((o) => o.label), ["残す", "ワークツリーを消す"]);
  for (const patch of [{ locked: true }, { working: true }, { missing_volume: "USB" }]) {
    const stuck = closingItemView(item(patch), BOTH, NO_CHECKS);
    assert.deepEqual(stuck.options.map((o) => o.disabled), [false, true, true]);
    assert.match(stuck.about.join(), /(消せ|片付けられ)ません/);
    assert.match(selectionBlockOf(plan(item(patch)), BOTH) ?? "", /「残す」を選んでください/);
    assert.equal(selectionBlockOf(plan(item(patch)), NO_SELECTION), null);
  }
});

test("移る予約の元に選ばれたブランチ: 「ワークツリーだけ消す」は選べ、ブランチも消すほうは選べない。先に選んでいても「残す」と読む", () => {
  const held = item({ moving_from: "続き" });
  const view = closingItemView(held, BOTH, NO_CHECKS);
  assert.deepEqual([view.choice, view.options.map((o) => o.disabled)], ["keep", [false, false, true]]);
  assert.deepEqual(view.about, ["チャット「続き」が、ブランチ「feat」を元に移る予約をしています。予約が済むか、取り消すまで、このブランチは消せません"]);
  assert.deepEqual(closingPicksOf(plan(held), BOTH, NO_CHECKS), []);
  assert.deepEqual(closingPicksOf(plan(held), FOLDER, NO_CHECKS).map((p) => p.kind === "worktree" && p.delete_branch), [false]);
  const branch = left({ moving_from: "続き" });
  assert.deepEqual(closingItemView(branch, withChoice(NO_SELECTION, branch, "both"), NO_CHECKS).options.map((o) => o.disabled), [false, true]);
});

test("注意と、一緒に消せるものは、消すほうを選んだときだけ出す。ほかに使っているチャットは、タスクの名前と件数と再開待ちを出す", () => {
  const used = item({
    loss: loss({ changes: n(2) }),
    others: { tasks: [{ number: 2, name: "別の作業", project: null }, { number: 3, name: "よそ", project: "blog" }], chats: 3, waiting: 1 },
    extras: { compose_names: ["app-feat"], db_connections: [], terminals: [{ title: "dev", command: "npm run dev" }] },
  });
  const kept = closingItemView(used, NO_SELECTION, NO_CHECKS);
  assert.deepEqual([kept.notes, kept.extras], [[], []]);
  const view = closingItemView(used, FOLDER, NO_CHECKS);
  assert.deepEqual(view.notes.slice(1), ["ほかのチャット 3 件もここを使っています（タスク: 0002 別の作業・blog の 0003 よそ）。消すと本体へ移ります。", "再開を待っているチャット 1 件の再開も取り消します。"]);
  assert.match(view.notes[0] ?? "", /変更が 2 ファイル/);
  assert.deepEqual(view.extras.map((c) => [c.key, c.checked]), [["down_volumes", true], ["close_terminals", true]]);
});

test("送る形: 残すものは送らない。見せたもの（ブランチ・失うもの）を添え、外したチェックだけを消さない。ターミナルは、見せていなければ閉じる", () => {
  const used = item({ extras: { compose_names: ["app-feat"], db_connections: [], terminals: [{ title: "dev", command: null }] } });
  assert.deepEqual(closingPicksOf(plan(used), NO_SELECTION, NO_CHECKS), []);
  const [pick] = closingPicksOf(plan(used), withExtra(BOTH, used, "down_volumes", false), NO_CHECKS);
  assert.deepEqual(pick, { kind: "worktree", path: "/w/feat", branch: "feat", folder: "present", delete_branch: true, delete_remote: null, seen: used.loss, down_volumes: false, drop_db_connections: false, close_terminals: true });
  assert.deepEqual(closingPicksOf(plan(item()), FOLDER, NO_CHECKS).map((p) => p.kind === "worktree" && p.close_terminals), [true]);
  // もうないフォルダの選びは捨てる
  assert.deepEqual(closingPicksOf(plan(item({ path: "/w/other" })), BOTH, NO_CHECKS), []);
});

test("選んだあとでブランチから外れた・別のブランチに替わったら、「残す」と読む（印・送る形・渡すブランチ・確かめの文）。ブランチへ戻れば、前の選びに戻る", () => {
  const detached = item({ branch: null, loss: loss({ detached: true, only_here: n(1) }) });
  const view = closingItemView(detached, BOTH, NO_CHECKS);
  assert.deepEqual([view.choice, view.notes, view.extras], ["keep", [], []]);
  assert.deepEqual([closingPicksOf(plan(detached), BOTH, NO_CHECKS), commitsWarningOf(plan(detached), BOTH), selectionBlockOf(plan({ ...detached, locked: true }), BOTH)], [[], null, null]);
  for (const changed of [detached, item({ branch: "other" })]) for (const selected of [FOLDER, BOTH]) assert.equal(closingItemView(changed, selected, NO_CHECKS).choice, "keep");
  assert.equal(closingItemView(item(), BOTH, NO_CHECKS).choice, "both");
});

test("フォルダのないワークツリー: 片付けるのは記録で、直し方を添える。選んだあとでフォルダの様子が変わったら「残す」と読む", () => {
  const gone = item({ folder: "missing", used_before: true });
  const view = closingItemView(gone, NO_SELECTION, NO_CHECKS);
  assert.deepEqual(view.options.map((o) => o.label), ["残す", "記録だけ片付ける", "記録とブランチを消す"]);
  assert.deepEqual(closingItemView(item({ folder: "missing", branch: null }), NO_SELECTION, NO_CHECKS).options.map((o) => o.label), ["残す", "記録だけ片付ける"]);
  assert.match(view.about.join("\n"), /このタスクで使っていました\nフォルダが見つかりません。.*git worktree repair/);
  assert.match(closingItemView(item({ folder: "replaced" }), NO_SELECTION, NO_CHECKS).about.join(), /別のフォルダがあります/);
  const record = withChoice(NO_SELECTION, gone, "folder");
  assert.deepEqual(closingPicksOf(plan(gone), record, NO_CHECKS).map((p) => p.kind === "worktree" && p.folder), ["missing"]);
  // フォルダが戻った: 同じ選びのままだと、フォルダごと消えてしまう
  const back = item();
  assert.deepEqual([closingItemView(back, record, NO_CHECKS).choice, closingPicksOf(plan(back), record, NO_CHECKS)], ["keep", []]);
});

test("残ったブランチ: 「残す / 消す」で選ぶ。記録との違いとほかのタスクを添え、消すなら 3 日の注意を出して、名前と見せたものだけを送る", () => {
  const branch = left({ drift: "added", also_in: [{ number: 140, name: "別の作業", project: null }], loss: loss({ only_here: n(1) }) });
  const view = closingItemView(branch, NO_SELECTION, NO_CHECKS);
  assert.deepEqual([view.title, view.path, view.choice, view.options.map((o) => o.label), view.notes], ["ブランチ「old」", null, "keep", ["残す", "消す"], []]);
  assert.deepEqual(view.about, ["このタスクで使ったブランチが、手元に残っています", "最後の作業のあとに、コミットが足されています", "ほかのタスク（0140 別の作業）でも使っています"]);
  assert.match(closingItemView(left({ drift: "other" }), NO_SELECTION, NO_CHECKS).about.join(), /別の作業に使われているかもしれません/);
  const removing = withChoice(NO_SELECTION, branch, "both");
  assert.match(closingItemView(branch, removing, NO_CHECKS).notes.join("\n"), /3 日を過ぎると戻せません/);
  assert.deepEqual(closingPicksOf(plan(item(), branch), removing, NO_CHECKS), [{ kind: "branch", branch: "old", delete_remote: null, seen: branch.loss }]);
  assert.deepEqual(countedOutOf(plan(item(), branch), removing, NO_CHECKS).deleting, ["old"]);
  assert.match(commitsWarningOf(plan(branch), removing) ?? "", /・old: 1 件/);
});

test("まとめて数え直すブランチは、残っているものが 2 つ以上あるときに、ブランチも消すと選んだもの（名前の順）", () => {
  const [a, b] = [item({ path: "/w/a", branch: "a" }), item({ path: "/w/b", branch: "b" })];
  const both = withChoice(withChoice(NO_SELECTION, b, "both"), a, "both");
  assert.deepEqual(countedOutOf(plan(b, a), both, NO_CHECKS).deleting, ["a", "b"]);
  assert.deepEqual(countedOutOf(plan(b, a), withChoice(both, a, "folder"), NO_CHECKS).deleting, ["b"]);
  assert.deepEqual([countedOutOf(plan(a), both, NO_CHECKS).deleting, countedOutOf(undefined, both, NO_CHECKS).deleting], [[], []]);
});

test("計画を取り直すきっかけ: ワークツリーを使うチャットの出入りと、作業の始まり・終わり。関わらないチャットと、変わっていない様子では取り直さない", () => {
  const used = plan(item({ users: [1, 2], working: true }), item({ path: "/w/idle", users: [3] }));
  assert.deepEqual(
    [{ id: 1, worktree_path: "/w/feat" }, { id: 1, worktree_path: null }, { id: 9, worktree_path: "/w/feat" }, { id: 9, worktree_path: null }].map((c) => changesUsers(used, c)),
    [false, true, true, false],
  );
  assert.deepEqual([changesWorking(used, 1, true), changesWorking(used, 1, false), changesWorking(used, 3, true), changesWorking(used, 3, false), changesWorking(used, 9, true)], [false, true, true, false, false]);
});

test("失うものを調べられなければ、その消し方では片付けられない。たどれなくなるコミットがあるときだけ、もう一度確かめる", () => {
  const unknown = plan(item({ loss: loss({ only_here: { ok: false, reason: "だめ" } }) }));
  assert.equal(selectionBlockOf(unknown, FOLDER), null);
  assert.match(selectionBlockOf(unknown, BOTH) ?? "", /調べられないので消せません/);
  const only = plan(item({ loss: loss({ only_here: n(2) }) }));
  assert.equal(commitsWarningOf(only, FOLDER), null);
  assert.match(commitsWarningOf(only, BOTH) ?? "", /3 日を過ぎると戻せません。\n\n・feat: 2 件/);
  const off = item({ branch: null, loss: loss({ detached: true, only_here: n(1) }) });
  assert.match(commitsWarningOf(plan(off), withChoice(NO_SELECTION, off, "folder")) ?? "", /・feat: 1 件/);
  assert.equal(commitsWarningOf(plan(item()), BOTH), null);
});

test("チャットの扱い: はじめは「そのまま」。片付けるほうを選ぶと、作業中のものを残すこと・固定が外れること・いつ消えるかを添える", () => {
  assert.equal(NO_SELECTION.chats, "keep");
  assert.equal(chatCleanupHelpOf("keep", 1), "チャットは一覧に残ります。");
  assert.match(chatCleanupHelpOf("archive", 1), /^一覧から隠れます。作業中のものは残します。固定したチャット 1 件も含みます（固定は外れます）。30 日たつと、ゴミ箱に入ります/);
  assert.equal(chatCleanupHelpOf("delete", 1), "子チャット（アーカイブ済みも）と一緒に、すぐゴミ箱に入ります。3 日以内なら戻せます。作業中のものは残します。固定したチャット 1 件も含みます（固定は外れます）。");
  assert.doesNotMatch(chatCleanupHelpOf("delete", 0), /固定/);
});

test("再開待ちの注意・結果の文", () => {
  assert.equal(waitingNoteOf(0, "cancelled"), null);
  assert.equal(waitingNoteOf(2, null), "再開を待っているチャットが 2 件あります。片付けると、再開を取り消します。");
  assert.equal(waitingNoteOf(2, "cancelled"), "再開を待っているチャットが 2 件あります。取消にすると、再開を取り消します。");
  assert.deepEqual(
    closingResultLines({
      removed: [{ kind: "worktree", name: "a", branch_deleted: true }, { kind: "worktree", name: "b", branch_deleted: false }, { kind: "branch", name: "old", branch_deleted: true }],
      remotes_started: ["old"],
      dropped: 1,
      archived: 0,
      trashed: 2,
      kept_chats: ["調べもの", "レビュー"],
      failures: [{ kind: "trash_chat", name: "設計", reason: "片付け中" }, { kind: "worktree", name: "c", reason: "だめ" }, { kind: "branch", name: "d", reason: "使用中" }, { kind: "remote_branch", name: "e", reason: "片付け中" }, { kind: "state", name: "完了", reason: "作業中" }],
    }),
    {
      failed: ["チャット「設計」を削除できませんでした: 片付け中", "ワークツリー「c」を消せませんでした: だめ", "ブランチ「d」を消せませんでした: 使用中", "GitHub 側のブランチ「e」を消し始められませんでした: 片付け中", "「完了」に移せませんでした: 作業中"],
      kept: ["作業中なので、そのまま残しました: 調べもの・レビュー"],
      done: ["消しました: a（ブランチも）・b・ブランチ old", "GitHub 側のブランチは、裏で消しています: old", "チャットを 2 件削除しました", "1 件の再開を取り消しました"],
    },
  );
  // 削除していなければ、指示の残っている所を添える
  assert.deepEqual(closingResultLines({ removed: [], remotes_started: [], dropped: 1, archived: 1, kept_chats: [], failures: [] }).done, ["チャットを 1 件アーカイブしました", "1 件の再開を取り消しました（指示は、止めた送信待ちに残っています）"]);
});
