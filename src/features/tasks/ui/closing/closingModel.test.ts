import assert from "node:assert/strict";
import { test } from "vitest";
import type { BranchItem, ClosingItem, ClosingPlan, WorktreeItem } from "@shared/tasks/closing";
import type { Counted, WorktreeLoss } from "@shared/worktrees/loss";
import { archiveHelpOf, changesUsers, changesWorking, closingItemView, closingPicksOf, closingResultLines, commitsWarningOf, deletingBranchesOf, NO_SELECTION, selectionBlockOf, waitingNoteOf, withChoice, withExtra } from "./closingModel";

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
  others: { tasks: [], chats: 0, waiting: 0 },
  extras: { compose_names: [], db_connections: [], terminals: [] },
  ...patch,
});
const left = (patch: Partial<BranchItem> = {}): BranchItem => ({ kind: "branch", branch: "old", loss: loss(), drift: "same", also_in: [], ...patch });
const plan = (...items: ClosingItem[]): ClosingPlan => ({ chats: 1, pinned: 0, working: [], waiting: 0, items });
const FOLDER = withChoice(NO_SELECTION, item(), "folder");
const BOTH = withChoice(NO_SELECTION, item(), "both");

test("選択肢: はじめは「残す」。ブランチがあれば 3 択、外れていれば 2 択。ロック・作業中なら消すほうを選べず、理由を出す", () => {
  const view = closingItemView(item(), NO_SELECTION);
  assert.deepEqual([view.title, view.choice, view.options.map((o) => o.label), view.about], ["ワークツリー「feat」", "keep", ["残す", "ワークツリーだけ消す", "ワークツリーとブランチを消す"], []]);
  const detached = closingItemView(item({ branch: null, loss: loss({ detached: true }) }), NO_SELECTION);
  assert.deepEqual(detached.options.map((o) => o.label), ["残す", "ワークツリーを消す"]);
  for (const patch of [{ locked: true }, { working: true }, { missing_volume: "USB" }]) {
    const stuck = closingItemView(item(patch), BOTH);
    assert.deepEqual(stuck.options.map((o) => o.disabled), [false, true, true]);
    assert.match(stuck.about.join(), /(消せ|片付けられ)ません/);
    assert.match(selectionBlockOf(plan(item(patch)), BOTH) ?? "", /「残す」を選んでください/);
    assert.equal(selectionBlockOf(plan(item(patch)), NO_SELECTION), null);
  }
});

test("注意と、一緒に消せるものは、消すほうを選んだときだけ出す。ほかに使っているチャットは、タスクの名前と件数と再開待ちを出す", () => {
  const used = item({
    loss: loss({ changes: n(2) }),
    others: { tasks: [{ number: 2, name: "別の作業", project: null }, { number: 3, name: "よそ", project: "blog" }], chats: 3, waiting: 1 },
    extras: { compose_names: ["app-feat"], db_connections: [], terminals: [{ title: "dev", command: "npm run dev" }] },
  });
  const kept = closingItemView(used, NO_SELECTION);
  assert.deepEqual([kept.notes, kept.extras], [[], []]);
  const view = closingItemView(used, FOLDER);
  assert.deepEqual(view.notes.slice(1), ["ほかのチャット 3 件もここを使っています（タスク: 0002 別の作業・blog の 0003 よそ）。消すと本体へ移ります。", "再開を待っているチャット 1 件の再開も取り消します。"]);
  assert.match(view.notes[0] ?? "", /変更が 2 ファイル/);
  assert.deepEqual(view.extras.map((c) => [c.key, c.checked]), [["down_volumes", true], ["close_terminals", true]]);
});

test("送る形: 残すものは送らない。見せたもの（ブランチ・失うもの）を添え、外したチェックだけを消さない。ターミナルは、見せていなければ閉じる", () => {
  const used = item({ extras: { compose_names: ["app-feat"], db_connections: [], terminals: [{ title: "dev", command: null }] } });
  assert.deepEqual(closingPicksOf(plan(used), NO_SELECTION), []);
  const [pick] = closingPicksOf(plan(used), withExtra(BOTH, used, "down_volumes", false));
  assert.deepEqual(pick, { kind: "worktree", path: "/w/feat", branch: "feat", folder: "present", delete_branch: true, seen: used.loss, down_volumes: false, drop_db_connections: false, close_terminals: true });
  assert.deepEqual(closingPicksOf(plan(item()), FOLDER).map((p) => p.kind === "worktree" && p.close_terminals), [true]);
  // もうないフォルダの選びは捨てる
  assert.deepEqual(closingPicksOf(plan(item({ path: "/w/other" })), BOTH), []);
});

test("「ブランチも消す」を選んだあとでブランチから外れたら、「残す」と読む（印・送る形・渡すブランチ・確かめの文）。「ワークツリーだけ」は残る。ブランチへ戻れば、前の選びに戻る", () => {
  const detached = item({ branch: null, loss: loss({ detached: true, only_here: n(1) }) });
  const view = closingItemView(detached, BOTH);
  assert.deepEqual([view.choice, view.notes, view.extras], ["keep", [], []]);
  assert.deepEqual([closingPicksOf(plan(detached), BOTH), commitsWarningOf(plan(detached), BOTH), selectionBlockOf(plan({ ...detached, locked: true }), BOTH)], [[], null, null]);
  assert.deepEqual([closingItemView(detached, FOLDER).choice, closingPicksOf(plan(detached), FOLDER).map((p) => p.kind === "worktree" && p.delete_branch)], ["folder", [false]]);
  assert.equal(closingItemView(item(), BOTH).choice, "both");
});

test("フォルダのないワークツリー: 片付けるのは記録で、直し方を添える。選んだあとでフォルダの様子が変わったら「残す」と読む", () => {
  const gone = item({ folder: "missing", used_before: true });
  const view = closingItemView(gone, NO_SELECTION);
  assert.deepEqual(view.options.map((o) => o.label), ["残す", "記録だけ片付ける", "記録とブランチを消す"]);
  assert.deepEqual(closingItemView(item({ folder: "missing", branch: null }), NO_SELECTION).options.map((o) => o.label), ["残す", "記録だけ片付ける"]);
  assert.match(view.about.join("\n"), /このタスクで使っていました\nフォルダが見つかりません。.*git worktree repair/);
  assert.match(closingItemView(item({ folder: "replaced" }), NO_SELECTION).about.join(), /別のフォルダがあります/);
  const record = withChoice(NO_SELECTION, gone, "folder");
  assert.deepEqual(closingPicksOf(plan(gone), record).map((p) => p.kind === "worktree" && p.folder), ["missing"]);
  // フォルダが戻った: 同じ選びのままだと、フォルダごと消えてしまう
  const back = item();
  assert.deepEqual([closingItemView(back, record).choice, closingPicksOf(plan(back), record)], ["keep", []]);
});

test("残ったブランチ: 「残す / 消す」で選ぶ。記録との違いとほかのタスクを添え、消すなら 3 日の注意を出して、名前と見せたものだけを送る", () => {
  const branch = left({ drift: "added", also_in: [{ number: 140, name: "別の作業", project: null }], loss: loss({ only_here: n(1) }) });
  const view = closingItemView(branch, NO_SELECTION);
  assert.deepEqual([view.title, view.path, view.choice, view.options.map((o) => o.label), view.notes], ["ブランチ「old」", null, "keep", ["残す", "消す"], []]);
  assert.deepEqual(view.about, ["このタスクで使ったブランチが、手元に残っています", "最後の作業のあとに、コミットが足されています", "ほかのタスク（0140 別の作業）でも使っています"]);
  assert.match(closingItemView(left({ drift: "other" }), NO_SELECTION).about.join(), /別の作業に使われているかもしれません/);
  const removing = withChoice(NO_SELECTION, branch, "both");
  assert.match(closingItemView(branch, removing).notes.join("\n"), /3 日を過ぎると戻せません/);
  assert.deepEqual(closingPicksOf(plan(item(), branch), removing), [{ kind: "branch", branch: "old", seen: branch.loss }]);
  assert.deepEqual(deletingBranchesOf(plan(item(), branch), removing), ["old"]);
  assert.match(commitsWarningOf(plan(branch), removing) ?? "", /・old: 1 件/);
});

test("まとめて数え直すブランチは、残っているものが 2 つ以上あるときに、ブランチも消すと選んだもの（名前の順）", () => {
  const [a, b] = [item({ path: "/w/a", branch: "a" }), item({ path: "/w/b", branch: "b" })];
  const both = withChoice(withChoice(NO_SELECTION, b, "both"), a, "both");
  assert.deepEqual(deletingBranchesOf(plan(b, a), both), ["a", "b"]);
  assert.deepEqual(deletingBranchesOf(plan(b, a), withChoice(both, a, "folder")), ["b"]);
  assert.deepEqual([deletingBranchesOf(plan(a), both), deletingBranchesOf(undefined, both)], [[], []]);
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
  const detached = plan(item({ branch: null, loss: loss({ detached: true, only_here: n(1) }) }));
  assert.match(commitsWarningOf(detached, FOLDER) ?? "", /・feat: 1 件/);
  assert.equal(commitsWarningOf(plan(item()), BOTH), null);
});

test("アーカイブの添え書き・再開待ちの注意・結果の文", () => {
  assert.match(archiveHelpOf({ chats: 2, pinned: 1 }), /^タスクのチャット 2 件（作業中のものはアーカイブしません）。固定したチャット 1 件も/);
  assert.equal(waitingNoteOf(0, "cancelled"), null);
  assert.equal(waitingNoteOf(2, null), "再開を待っているチャットが 2 件あります。片付けると、再開を取り消します。");
  assert.equal(waitingNoteOf(2, "cancelled"), "再開を待っているチャットが 2 件あります。取消にすると、再開を取り消します。");
  assert.deepEqual(
    closingResultLines({
      removed: [{ kind: "worktree", name: "a", branch_deleted: true }, { kind: "worktree", name: "b", branch_deleted: false }, { kind: "branch", name: "old", branch_deleted: true }],
      dropped: 1,
      archived: 0,
      kept_chats: ["調べもの", "レビュー"],
      failures: [{ kind: "worktree", name: "c", reason: "だめ" }, { kind: "branch", name: "d", reason: "使用中" }, { kind: "state", name: "完了", reason: "作業中" }],
    }),
    {
      failed: ["ワークツリー「c」を消せませんでした: だめ", "ブランチ「d」を消せませんでした: 使用中", "「完了」に移せませんでした: 作業中"],
      kept: ["作業中なので、アーカイブせずに残しました: 調べもの・レビュー"],
      done: ["消しました: a（ブランチも）・b・ブランチ old", "1 件の再開を取り消しました（指示は、止めた送信待ちに残っています）"],
    },
  );
});
