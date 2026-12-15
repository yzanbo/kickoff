import assert from "node:assert/strict";
import { test } from "vitest";
import type { GitHubConnection } from "@shared/github/types";
import { makeTaskGitHubLink } from "@shared/tasks/testing";
import { githubLinkOpenMode } from "./taskGitHubModel";

const readyConn = (repo = "owner/repo", host = "github.com"): GitHubConnection => ({
  repo,
  host,
  account: "alice",
  reason: null,
});

test("githubLinkOpenMode: 連携先と一致し接続できるときだけ Kickoff 内で開き、別リポジトリ・認証切れ・未接続は保存 URL に切り替える", () => {
  const link = makeTaskGitHubLink(1, { host: "github.com", repo: "Owner/Repo" });
  assert.equal(githubLinkOpenMode(link, readyConn("owner/repo", "github.com")), "kickoff");
  assert.equal(githubLinkOpenMode(link, readyConn("owner/other", "github.com")), "url");
  assert.equal(githubLinkOpenMode(link, readyConn("owner/repo", "git.example.com")), "url");
  assert.equal(githubLinkOpenMode(link, { repo: "owner/repo", host: "github.com", account: null, reason: "認証切れ" }), "url");
  assert.equal(githubLinkOpenMode(link, null), "url");
  assert.equal(githubLinkOpenMode(link, undefined), "url");
});
