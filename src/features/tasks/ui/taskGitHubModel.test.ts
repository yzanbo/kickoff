import assert from "node:assert/strict";
import { test } from "vitest";
import { makeGitHubItemSummary } from "@shared/github/testing";
import type { GitHubItemSummary } from "@shared/github/types";
import { TASK_GITHUB_STALE, TASK_GITHUB_UNAVAILABLE, type TaskGitHubLinkState } from "@shared/tasks/githubLinks";
import { makeTaskGitHubLink } from "@shared/tasks/testing";
import { githubHeadMarks, githubLinkOpenMode, githubLinkRowView, githubRecheckInterval, isLinkedRepo, TASK_GITHUB_CHECKING, TASK_GITHUB_RECHECK_MS } from "./taskGitHubModel";

const fresh: TaskGitHubLinkState = { id: 1, item: makeGitHubItemSummary(1), problem: null };
const offline = "GitHub につながりませんでした。ネットワークを確かめてください";
const closedIssue = makeGitHubItemSummary(3, {
  kind: "issue",
  state: "closed",
  state_reason: "not_planned",
  head_ref: null,
  base_ref: null,
  head_owner: null,
  merge_conflict: null,
  approvals: null,
});

test("githubLinkOpenMode: 連携先と同じリポジトリで、いま GitHub に聞けたものだけ Kickoff 内で開き、ほかは保存 URL", () => {
  const link = makeTaskGitHubLink(1, { host: "github.com", repo: "Owner/Repo" });
  const linked = { host: "github.com", repo: "owner/repo" };
  assert.equal(githubLinkOpenMode(link, linked, fresh), "kickoff");
  assert.equal(githubLinkOpenMode(link, { host: "github.com", repo: "owner/other" }, fresh), "url");
  assert.equal(githubLinkOpenMode(link, { host: "git.example.com", repo: "owner/repo" }, fresh), "url");
  // 聞けない（最後に確認したもの）・ない・まだ届いていない・連携先なし
  assert.equal(githubLinkOpenMode(link, linked, { ...fresh, problem: offline }), "url");
  assert.equal(githubLinkOpenMode(link, linked, { id: 1, item: null, problem: "GitHub で見つからないか、このアカウントでは見られません" }), "url");
  assert.equal(githubLinkOpenMode(link, linked, undefined), "url");
  assert.equal(githubLinkOpenMode(link, null, fresh), "url");
  assert.equal(githubLinkOpenMode(link, undefined, fresh), "url");
  // リポジトリ名を出すのは、連携先と違うときだけ（連携先が分からなければ違うものとする）
  assert.deepEqual([linked, { host: "github.com", repo: "owner/other" }, null, undefined].map((l) => isLinkedRepo(link, l)), [true, false, false, false]);
});

const none = { item: null, stateLabel: null, tone: null, checks: [], merged: null, branches: null };
const texts = (state: TaskGitHubLinkState) => githubLinkRowView(state, false, null).checks.map((c) => (c.problem ? `!${c.text}` : c.text));
const stateOf = (item: GitHubItemSummary, problem: string | null = null): TaskGitHubLinkState => ({ id: item.number, item, problem });

test("githubLinkRowView: 取れたら題名と状態の名前・PR のブランチ、最後に確認したものは理由つきで添える", () => {
  const branches = { head: "feat/x", base: "main" };
  const open = { item: makeGitHubItemSummary(1), stateLabel: "開いている", tone: "open", checks: [{ text: "衝突なし", problem: false }], merged: null, branches };
  assert.deepEqual(githubLinkRowView(fresh, false, null), { ...open, note: null, noteTip: null });
  assert.deepEqual(githubLinkRowView({ ...fresh, problem: offline }, false, null), { ...open, note: TASK_GITHUB_STALE, noteTip: offline });
  // フォークの元は持ち主つき・Issue はブランチなし
  const fork = makeGitHubItemSummary(2, { state: "merged", head_owner: "fork" });
  assert.deepEqual(githubLinkRowView({ id: 2, item: fork, problem: null }, false, null).branches, { head: "fork:feat/x", base: "main" });
  const issueView = githubLinkRowView(stateOf(closedIssue), false, null);
  assert.deepEqual([issueView.stateLabel, issueView.branches, issueView.checks, issueView.merged], ["やらないことにして閉じた", null, [], null]);
});

test("githubLinkRowView: 開いている PR は CI・衝突・承認を出し、直さないとマージできないものだけ赤。使っていない項目と、まだ計算していない衝突は出さない", () => {
  const row = (patch: Partial<GitHubItemSummary>) => texts(stateOf(makeGitHubItemSummary(1, patch)));
  assert.deepEqual(row({ checks: "failure", merge_conflict: true, review_decision: "changes_requested", approvals: 1 }), ["!CI 失敗", "!衝突あり", "!変更の依頼", "承認 1"]);
  assert.deepEqual(row({ checks: "pending", merge_conflict: null, review_decision: "review_required" }), ["CI 実行中", "承認待ち"]);
  assert.deepEqual(row({ checks: "success", review_decision: "approved", approvals: 2 }), ["CI 成功", "衝突なし", "承認 2"]);
  assert.deepEqual(row({ is_draft: true, checks: "success" }), ["CI 成功", "衝突なし"]);
  // 閉じた・マージ済みでは出さない
  assert.deepEqual(row({ state: "closed", checks: "failure", merge_conflict: true }), []);
});

test("githubLinkRowView: マージ済みは、いつ・どこへ", () => {
  const now = new Date("2026-12-24T12:00:00");
  const merged = makeGitHubItemSummary(3, { state: "merged", merged_at: new Date("2026-12-24T09:05:00").toISOString(), merge_conflict: null });
  const view = githubLinkRowView(stateOf(merged), false, null, now);
  assert.deepEqual([view.stateLabel, view.tone, view.merged, view.checks], ["マージ済み", "merged", "今日 09:05 に main へ", []]);
});

test("githubLinkRowView: 取れなければ「状態を取れません」と理由、まだ届いていなければ確かめている", () => {
  assert.deepEqual(githubLinkRowView({ id: 1, item: null, problem: offline }, false, null), { ...none, note: TASK_GITHUB_UNAVAILABLE, noteTip: offline });
  assert.deepEqual(githubLinkRowView(undefined, true, null), { ...none, note: TASK_GITHUB_CHECKING, noteTip: null });
  // 状態のルートそのものが失敗した
  assert.deepEqual(githubLinkRowView(undefined, false, "コアにつながりません"), { ...none, note: TASK_GITHUB_UNAVAILABLE, noteTip: "コアにつながりません" });
  assert.deepEqual(githubLinkRowView(undefined, false, null), { ...none, note: TASK_GITHUB_UNAVAILABLE, noteTip: null });
});

test("githubHeadMarks: 1 件は番号と状態、いくつもあれば状態ごとの数。止めているものは後ろに 1 つずつ、聞けなかったものは不明の数", () => {
  const marks = (...states: TaskGitHubLinkState[]) => githubHeadMarks(states).map((m) => (m.blocking ? `!${m.text}` : `${m.tone ?? "-"}:${m.text}`));
  const failing = makeGitHubItemSummary(107, { checks: "failure" });
  const merged = makeGitHubItemSummary(106, { state: "merged" });
  assert.deepEqual(marks(stateOf(makeGitHubItemSummary(107))), ["open:#107 開いている"]);
  assert.deepEqual(marks(stateOf(failing)), ["open:#107 開いている", "!CI 失敗"]);
  assert.deepEqual(marks(stateOf(merged), stateOf(failing), stateOf({ ...failing, number: 108, merge_conflict: true })), ["open:開いている 2", "merged:マージ済み 1", "!衝突あり", "!CI 失敗"]);
  // 待てば済むもの（途中・承認待ち・下書き）は見出しに出さない
  assert.deepEqual(marks(stateOf(makeGitHubItemSummary(5, { is_draft: true, checks: "pending", review_decision: "review_required" }))), ["draft:#5 下書き"]);
  // 聞けなかったものだけなら件数だけ（空）。混ざれば不明の数
  assert.deepEqual(marks(stateOf(merged, offline)), []);
  assert.deepEqual(marks(stateOf(merged), stateOf(closedIssue, offline)), ["merged:マージ済み 1", "-:不明 1"]);
  assert.deepEqual(marks(), []);
});

test("githubRecheckInterval: CI が途中か、衝突をまだ計算している開いた PR がある間だけ聞き直す", () => {
  const every = (patch: Partial<GitHubItemSummary>) => githubRecheckInterval([fresh, stateOf(makeGitHubItemSummary(2, patch))]);
  assert.equal(every({ checks: "pending" }), TASK_GITHUB_RECHECK_MS);
  assert.equal(every({ merge_conflict: null }), TASK_GITHUB_RECHECK_MS);
  assert.equal(every({ checks: "failure" }), undefined);
  assert.equal(every({ state: "merged", merge_conflict: null }), undefined);
  assert.equal(githubRecheckInterval([stateOf(closedIssue)]), undefined);
  assert.equal(githubRecheckInterval(undefined), undefined);
});
