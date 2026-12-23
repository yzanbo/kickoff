// GitHub 側の答えと選びの組み合わせ（見せ方・送る形・まとめて除くもの）。選びの形は closingModel、送る形は closingPicksModel
import assert from "node:assert/strict";
import { test } from "vitest";
import type { BranchItem, ClosingItem, ClosingPlan, RemoteBranchItem, RemoteCheckResult, WorktreeItem } from "@shared/tasks/closing";
import { closingKey } from "@shared/tasks/closing";
import type { WorktreeCleanupEvent, WorktreeCleanupJob } from "@shared/worktrees/cleanup";
import type { RemoteVerdict } from "@shared/worktrees/remoteBranch";
import { closingItemView, NO_SELECTION, withChoice, withRemote } from "./closingModel";
import { closingPicksOf, countedOutOf, NOTHING_COUNTED_OUT } from "./closingPicksModel";
import { NO_CHECKS, changesRemote, remoteAskedOf, seeksRemoteOnly, showsItem, type RemoteChecks } from "./remoteChecksModel";

const loss = { tip: "a", detached: false, changes: { ok: true, count: 0 }, unpushed: { ok: true, count: 0 }, only_here: { ok: true, count: 0 }, has_remote: true, pushed: true } as const;
const branch = (name: string): BranchItem => ({ kind: "branch", branch: name, loss, moving_from: null, drift: "same", also_in: [] });
const remoteOnly = (name: string): RemoteBranchItem => ({ kind: "remote_branch", remote: "origin", branch: name, also_in: [] });
const worktree = (name: string | null): WorktreeItem => ({
  kind: "worktree",
  path: "/w/feat",
  branch: name,
  folder: "present",
  missing_volume: null,
  used_before: false,
  drift: "same",
  also_in: [],
  locked: false,
  working: false,
  users: [],
  loss,
  moving_from: null,
  others: { tasks: [], chats: 0, waiting: 0 },
  extras: { compose_names: [], db_connections: [], terminals: [] },
});
const plan = (...items: ClosingItem[]): ClosingPlan => ({ chats: 0, pinned: 0, working: [], waiting: 0, items });
const deletable = (tip = "a"): RemoteVerdict => ({ kind: "deletable", tip, pr: 5 });
const answer = (item: ClosingItem, verdict: RemoteVerdict, patch: Partial<RemoteCheckResult> = {}): RemoteCheckResult => ({
  key: closingKey(item),
  target: { remote: "origin", branch: item.branch ?? "" },
  verdict,
  crossed: null,
  merged_heads: [],
  ...patch,
});
const checks = (...results: RemoteCheckResult[]): RemoteChecks => ({ ...NO_CHECKS, results });
const CHECKING: RemoteChecks = { ...NO_CHECKS, checking: true };

test("「GitHub 側のブランチも消す」は、ブランチも消すと選んだときだけ出す。はじめは外れていて、消せるときだけ押せる。選んだら、戻らないことを添えて頼みを送る", () => {
  const item = worktree("feat");
  const got = checks(answer(item, deletable()));
  for (const s of [NO_SELECTION, withChoice(NO_SELECTION, item, "folder")]) assert.equal(closingItemView(item, s, got).remote, null);
  const both = withChoice(NO_SELECTION, item, "both");
  const view = closingItemView(item, both, got);
  assert.deepEqual([view.remote, view.notes], [{ label: "GitHub 側のブランチも消す", tip: "a", checked: false, help: "PR #5 はマージ済みです", retry: false }, []]);
  assert.deepEqual(closingPicksOf(plan(item), both, got).map((p) => p.kind === "worktree" && p.delete_remote), [null]);
  const chosen = withRemote(both, item, "a");
  assert.match(closingItemView(item, chosen, got).notes.join(), /ゴミ箱から戻せるのは手元のブランチだけ/);
  assert.deepEqual(closingPicksOf(plan(item), chosen, got).map((p) => p.kind === "worktree" && p.delete_remote), [{ target: { remote: "origin", branch: "feat" }, seen_tip: "a" }]);
  // ワークツリーだけに選び直したら送らず、もう一度ブランチも選んでも、外れた形から始める
  const folder = withChoice(chosen, item, "folder");
  assert.deepEqual(closingPicksOf(plan(item), folder, got).map((p) => p.kind === "worktree" && p.delete_remote), [null]);
  assert.equal(closingItemView(item, withChoice(folder, item, "both"), got).remote?.checked, false);
});

test("選んだあとで、GitHub 側の先が変わった・消せなくなった・聞き直しているときは、チェックが外れて送らない", () => {
  const item = branch("feat");
  const chosen = withRemote(withChoice(NO_SELECTION, item, "both"), item, "a");
  for (const verdict of [deletable("b"), { kind: "open", prs: [8] }, { kind: "deleted" }] satisfies RemoteVerdict[]) {
    const got = checks(answer(item, verdict));
    assert.notEqual(closingItemView(item, chosen, got).remote?.checked, true);
    assert.deepEqual(closingPicksOf(plan(item), chosen, got).map((p) => p.kind === "branch" && p.delete_remote), [null]);
  }
  assert.deepEqual(closingPicksOf(plan(item), chosen, CHECKING).map((p) => p.kind === "branch" && p.delete_remote), [null]);
  // ワークツリーが別のブランチに切り替わったら、前のブランチの答えは使わない
  const old = checks(answer(worktree("feat"), deletable()));
  const switched = withRemote(withChoice(NO_SELECTION, worktree("other"), "both"), worktree("other"), "a");
  assert.equal(closingItemView(worktree("other"), switched, old).remote, null);
});

test("答えごとの見え方: 待つ間は薄い文だけ。消せないなら押せないチェックと理由。GitHub になければ文だけ、GitHub を使っていなければ何も出さない", () => {
  const item = branch("feat");
  const both = withChoice(NO_SELECTION, item, "both");
  const seen = (c: RemoteChecks) => {
    const { remote, remoteLines } = closingItemView(item, both, c);
    return [remote && [remote.tip, remote.checked, remote.help], remoteLines];
  };
  assert.deepEqual(seen(CHECKING), [null, ["GitHub 側を確かめています。失うコミットの数は変わるかもしれません"]]);
  assert.deepEqual(seen(checks(answer(item, { kind: "open", prs: [8] }))), [[null, false, "このブランチの PR（#8）がまだ開いているので、消せません"], []]);
  assert.deepEqual(seen({ ...NO_CHECKS, error: "つながりません" }), [[null, false, "GitHub 側を確かめられませんでした（つながりません）"], []]);
  assert.deepEqual(seen(checks(answer(item, { kind: "deleted" }))), [null, ["GitHub 側は削除済みです"]]);
  assert.deepEqual(seen(checks(answer(item, { kind: "none" }, { target: null }))), [null, []]);
  const crossed = seen(checks(answer(item, deletable(), { crossed: "origin/develop" })));
  assert.deepEqual(crossed, [["a", false, "PR #5 はマージ済みです。追いかけ先は「origin/develop」です。名前が違うので、「origin/develop」は消しません"], []]);
});

test("GitHub 側だけのブランチは、残っているか確かめられなかったときだけ出し、チェック 1 つで選ぶ", () => {
  const item = remoteOnly("gone");
  const shown = (verdict: RemoteVerdict) => showsItem(item, checks(answer(item, verdict)));
  assert.deepEqual([deletable(), { kind: "not_merged" }, { kind: "unknown", reason: "だめ" }].map((v) => shown(v as RemoteVerdict)), [true, true, true]);
  assert.deepEqual(["none", "never_pushed", "deleted", "default"].map((kind) => shown({ kind } as RemoteVerdict)), [false, false, false, false]);
  assert.deepEqual([showsItem(item, CHECKING), showsItem(branch("a"), CHECKING), seeksRemoteOnly(plan(item), CHECKING), seeksRemoteOnly(plan(branch("a")), CHECKING)], [false, true, true, false]);
  const got = checks(answer(item, deletable()));
  const view = closingItemView(item, NO_SELECTION, got);
  assert.deepEqual([view.title, view.options, view.about, view.remote?.label], ["GitHub 側のブランチ「gone」", [], ["このタスクで使ったブランチが、GitHub 側に残っています"], "GitHub 側のブランチを消す"]);
  assert.deepEqual(closingItemView(item, NO_SELECTION, { ...NO_CHECKS, error: "だめ" }).about, []);
  assert.deepEqual(closingPicksOf(plan(item), NO_SELECTION, got), []);
  const chosen = withRemote(NO_SELECTION, item, "a");
  assert.match(closingItemView(item, chosen, got).notes.join(), /Kickoff からは戻せません/);
  assert.deepEqual(closingPicksOf(plan(item), chosen, got), [{ kind: "remote_branch", request: { target: { remote: "origin", branch: "gone" }, seen_tip: "a" } }]);
});

test("まとめて除くもの: 削除済みと、消すと選んだ GitHub 側のブランチ・マージ済みの PR のコミット（1 つでも渡す）。手元のものがなければ、数えるものがないので渡さない", () => {
  const [a, b, gone] = [branch("a"), branch("b"), remoteOnly("gone")];
  const got = checks(answer(a, deletable(), { merged_heads: ["h2"] }), answer(b, { kind: "deleted" }, { merged_heads: ["h1", "h2"] }), answer(gone, deletable()));
  assert.deepEqual(countedOutOf(plan(a), NO_SELECTION, got), { deleting: [], remotes: [], merged: ["h2"] });
  const chosen = withRemote(withChoice(NO_SELECTION, a, "both"), a, "a");
  assert.deepEqual(countedOutOf(plan(b, a, gone), chosen, got), { deleting: ["a"], remotes: ["origin/a", "origin/b"], merged: ["h1", "h2"] });
  assert.deepEqual(countedOutOf(plan(gone), withRemote(NO_SELECTION, gone, "a"), got), NOTHING_COUNTED_OUT);
  assert.deepEqual([countedOutOf(undefined, chosen, got), countedOutOf(plan(a, b), NO_SELECTION, CHECKING)], [NOTHING_COUNTED_OUT, NOTHING_COUNTED_OUT]);
});

test("確かめられなかったときと、移る予約の元のときだけ、もう一度確かめるボタンを添える（ほかの理由で消せないものは、聞き直しても変わらない）", () => {
  const retryOf = (item: ClosingItem, c: RemoteChecks) => closingItemView(item, withChoice(NO_SELECTION, item, "both"), c).remote?.retry;
  for (const item of [worktree("feat"), branch("feat"), remoteOnly("feat")]) {
    assert.equal(retryOf(item, checks(answer(item, { kind: "unknown", reason: "時間内に答えがありませんでした" }))), true);
    // 予約が済むか取り消されれば、消せるようになる
    assert.equal(retryOf(item, checks(answer(item, { kind: "move_base", branch: "origin/feat", chat: "続き" }))), true);
    assert.equal(retryOf(item, { ...NO_CHECKS, error: "つながりません" }), true);
    for (const verdict of [deletable(), { kind: "protected" }, { kind: "not_merged" }] satisfies RemoteVerdict[]) assert.equal(retryOf(item, checks(answer(item, verdict))), false);
  }
});

test("裏で GitHub 側を消し終えたら（失敗でも）聞き直す。途中・ほかのプロジェクト・計画にないブランチ・GitHub 側を触らない後片付けでは聞き直さない", () => {
  const job = { id: "c1", project_id: 1, path: null, branch: "a", window_id: null, steps: ["remote"] } satisfies WorktreeCleanupJob;
  const asks = (e: WorktreeCleanupEvent, p: ClosingPlan | undefined = plan(remoteOnly("a"))) => changesRemote(1, p, e);
  assert.deepEqual([asks({ ...job, state: "done" }), asks({ ...job, state: "failed", errors: [] }), asks({ ...job, path: "/w/a", steps: ["remote", "pull"], state: "done" })], [true, true, true]);
  assert.deepEqual([asks({ ...job, state: "started" }), asks({ ...job, project_id: 2, state: "done" }), asks({ ...job, branch: "b", state: "done" }), asks({ ...job, steps: ["pull"], state: "done" })], [false, false, false, false]);
  assert.equal(changesRemote(1, undefined, { ...job, state: "done" }), false);
});

test("聞き直すのは、項目か、そのブランチが変わったとき。ブランチのないワークツリーだけなら聞かない", () => {
  assert.equal(remoteAskedOf(plan(worktree("feat"))), remoteAskedOf(plan({ ...worktree("feat"), working: true })));
  assert.notEqual(remoteAskedOf(plan(worktree("feat"))), remoteAskedOf(plan(worktree("other"))));
  assert.notEqual(remoteAskedOf(plan(branch("a"))), remoteAskedOf(plan(remoteOnly("a"))));
  assert.deepEqual([remoteAskedOf(plan(worktree(null))), remoteAskedOf(undefined)], ["", ""]);
});
