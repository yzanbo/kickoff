import assert from "node:assert/strict";
import { test } from "vitest";
import { parseTaskGitHubUrl, taskGitHubLinkLabel } from "./githubLinks";

test("parseTaskGitHubUrl: PR・Issue の表記ゆれを正規化し、同じ項目を同じキーにする", () => {
  const pr1 = parseTaskGitHubUrl("https://github.com/Nexy-Apps/Kickoff/pull/42");
  const pr2 = parseTaskGitHubUrl("https://GITHUB.COM/nexy-apps/kickoff/pull/42/files?w=1#diff-1");
  assert.equal(pr1.ok, true);
  assert.equal(pr2.ok, true);
  if (pr1.ok && pr2.ok) {
    assert.equal(pr1.value.kind, "pr");
    assert.equal(pr1.value.number, 42);
    assert.equal(pr1.value.url, "https://github.com/Nexy-Apps/Kickoff/pull/42");
    assert.deepEqual(
      [pr1.value.host, pr1.value.repo_key, pr1.value.kind, pr1.value.number],
      [pr2.value.host, pr2.value.repo_key, pr2.value.kind, pr2.value.number],
    );
    assert.equal(taskGitHubLinkLabel(pr1.value), "PR Nexy-Apps/Kickoff#42");
  }

  const issue = parseTaskGitHubUrl("https://github.com/owner/repo/issues/15#issuecomment-9");
  assert.equal(issue.ok, true);
  if (issue.ok) {
    assert.equal(issue.value.kind, "issue");
    assert.equal(issue.value.number, 15);
    assert.equal(issue.value.url, "https://github.com/owner/repo/issues/15");
    assert.equal(taskGitHubLinkLabel(issue.value), "Issue owner/repo#15");
  }

  // 将来 GitHub Enterprise ホストが許可一覧に加わった場合も同様に扱える
  const ghe = parseTaskGitHubUrl("https://git.example.com/team/app/pull/7", ["github.com", "git.example.com"]);
  assert.equal(ghe.ok, true);
  if (ghe.ok) assert.equal(ghe.value.host, "git.example.com");
});

test("parseTaskGitHubUrl: PR・Issue 以外の URL や対象外ホストを理由付きで拒否する", () => {
  for (const bad of [
    "",
    "not-a-url",
    "http://github.com/owner/repo/pull/1",
    "https://gitlab.com/owner/repo/pull/1",
    "https://github.com/owner/repo",
    "https://github.com/owner/repo/pulls",
    "https://github.com/owner/repo/commit/abc1234",
    "https://github.com/owner/repo/discussions/5",
    "https://github.com/owner/repo/pull/0",
  ]) {
    const res = parseTaskGitHubUrl(bad);
    assert.equal(res.ok, false, bad);
    if (!res.ok) assert.ok(res.error.length > 0, bad);
  }
});
