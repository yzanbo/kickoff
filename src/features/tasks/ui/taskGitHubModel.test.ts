import assert from "node:assert/strict";
import { test } from "vitest";
import { makeGitHubItemSummary } from "@shared/github/testing";
import { TASK_GITHUB_STALE, TASK_GITHUB_UNAVAILABLE, type TaskGitHubLinkState } from "@shared/tasks/githubLinks";
import { makeTaskGitHubLink } from "@shared/tasks/testing";
import { githubLinkOpenMode, githubLinkRowView, TASK_GITHUB_CHECKING } from "./taskGitHubModel";

const fresh: TaskGitHubLinkState = { id: 1, item: makeGitHubItemSummary(1), problem: null };
const offline = "GitHub につながりませんでした。ネットワークを確かめてください";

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
});

test("githubLinkRowView: 取れたら題名と状態の名前・PR のブランチ、最後に確認したものは理由つきで添える", () => {
  const branches = { head: "feat/x", base: "main" };
  assert.deepEqual(githubLinkRowView(fresh, false, null), { item: makeGitHubItemSummary(1), stateLabel: "開いている", branches, note: null, noteTip: null });
  assert.deepEqual(githubLinkRowView({ ...fresh, problem: offline }, false, null), { item: makeGitHubItemSummary(1), stateLabel: "開いている", branches, note: TASK_GITHUB_STALE, noteTip: offline });
  // フォークの元は持ち主つき・Issue はブランチなし
  const fork = makeGitHubItemSummary(2, { state: "merged", head_owner: "fork" });
  assert.deepEqual(githubLinkRowView({ id: 2, item: fork, problem: null }, false, null).branches, { head: "fork:feat/x", base: "main" });
  const issue = makeGitHubItemSummary(3, { kind: "issue", state: "closed", state_reason: "not_planned", head_ref: null, base_ref: null, head_owner: null });
  const issueView = githubLinkRowView({ id: 3, item: issue, problem: null }, false, null);
  assert.deepEqual([issueView.stateLabel, issueView.branches], ["やらないことにして閉じた", null]);
});

test("githubLinkRowView: 取れなければ「状態を取れません」と理由、まだ届いていなければ確かめている", () => {
  assert.deepEqual(githubLinkRowView({ id: 1, item: null, problem: offline }, false, null), { item: null, stateLabel: null, branches: null, note: TASK_GITHUB_UNAVAILABLE, noteTip: offline });
  assert.deepEqual(githubLinkRowView(undefined, true, null), { item: null, stateLabel: null, branches: null, note: TASK_GITHUB_CHECKING, noteTip: null });
  // 状態のルートそのものが失敗した
  assert.deepEqual(githubLinkRowView(undefined, false, "コアにつながりません"), { item: null, stateLabel: null, branches: null, note: TASK_GITHUB_UNAVAILABLE, noteTip: "コアにつながりません" });
  assert.deepEqual(githubLinkRowView(undefined, false, null), { item: null, stateLabel: null, branches: null, note: TASK_GITHUB_UNAVAILABLE, noteTip: null });
});
