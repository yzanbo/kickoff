// 連携先の GitHub のリポジトリの決め方（remote の URL の読み方・自動で選ぶ順・fork のときの head の持ち主）
import assert from "node:assert/strict";
import { test } from "vitest";
import type { GitHubRemote } from "@shared/git/types";
import { autoGitHubRemote, linkedRemoteOf, parseGitHubRemotes, parseGitHubUrl, parsePushRepos, pickGitHubTarget, prHeadOf, readPrHeads, resolveBranchTarget } from "./target";
import { githubHostEnv, parseGhAccounts } from "./account";
import { repoArgs } from "./pulls";
import { gitRepo } from "@/foundation/core/testing/gitRepo";
import { tempDir } from "@/foundation/core/testing/tempDir";

const gh = (repo: string) => ({ host: "github.com", repo });

test("remote の URL: https・ssh・git@ の GitHub をホストと「持ち主/名前」にし、GitHub でなければ null", () => {
  assert.deepEqual(parseGitHubUrl("https://github.com/yzanbo/kickoff.git"), gh("yzanbo/kickoff"));
  assert.deepEqual(parseGitHubUrl("https://token@github.com/o/r"), gh("o/r"));
  assert.deepEqual(parseGitHubUrl("https://GitHub.com/o/r/"), gh("o/r"));
  assert.deepEqual(parseGitHubUrl("git@github.com:o/r.git"), gh("o/r"));
  assert.deepEqual(parseGitHubUrl("ssh://git@github.com/o/my.repo.git"), gh("o/my.repo"));
  assert.deepEqual(parseGitHubUrl("ssh://git@github.com:22/o/r.git"), gh("o/r"));
  // ユーザー名を省いたもの・コロンのあとに「/」があるもの
  assert.deepEqual(parseGitHubUrl("github.com:o/r.git"), gh("o/r"));
  assert.deepEqual(parseGitHubUrl("git@github.com:/o/r.git"), gh("o/r"));
  assert.equal(parseGitHubUrl("github.com://o/r"), null);
  assert.equal(parseGitHubUrl("https://gitlab.com/o/r.git"), null);
  assert.equal(parseGitHubUrl("https://github.com/o/r/tree/main"), null);
  assert.equal(parseGitHubUrl("/Users/me/repo"), null);
});

test("remote の URL: GitHub として扱うホストを渡せば、ほかのホスト（GitHub Enterprise）も読む。渡さなければ github.com だけ", () => {
  const hosts = ["github.com", "GHE.example.com"];
  assert.deepEqual(parseGitHubUrl("https://ghe.example.com/team/app.git", hosts), { host: "ghe.example.com", repo: "team/app" });
  assert.deepEqual(parseGitHubUrl("git@ghe.example.com:team/app.git", hosts), { host: "ghe.example.com", repo: "team/app" });
  assert.deepEqual(parseGitHubUrl("ssh://git@GHE.example.com:2222/team/app", hosts), { host: "ghe.example.com", repo: "team/app" });
  assert.equal(parseGitHubUrl("https://ghe.example.com/team/app.git"), null);
});

test("gh・git に渡す環境変数: github.com は GH_TOKEN だけ、Enterprise は GH_HOST と GH_ENTERPRISE_TOKEN（*.ghe.com は GH_TOKEN）", () => {
  assert.deepEqual(githubHostEnv("github.com", "t"), { GH_TOKEN: "t" });
  assert.deepEqual(githubHostEnv("github.com", null), {});
  assert.deepEqual(githubHostEnv("GHE.example.com", "t"), { GH_HOST: "ghe.example.com", GH_ENTERPRISE_TOKEN: "t" });
  assert.deepEqual(githubHostEnv("ghe.example.com", null), { GH_HOST: "ghe.example.com" });
  assert.deepEqual(githubHostEnv("corp.ghe.com", "t"), { GH_HOST: "corp.ghe.com", GH_TOKEN: "t" });
});

test("gh の --repo: github.com は「持ち主/名前」、Enterprise は「ホスト/持ち主/名前」。連携先がなければ渡さない", () => {
  assert.deepEqual(repoArgs({ host: "github.com", repo: "o/r" }), ["--repo", "o/r"]);
  assert.deepEqual(repoArgs({ host: "ghe.example.com", repo: "o/r" }), ["--repo", "ghe.example.com/o/r"]);
  assert.deepEqual(repoArgs(null), []);
});

test("git remote -v: 取ってくる側の GitHub の remote だけを、名前ごとに 1 つ", () => {
  const out = [
    "origin\thttps://github.com/me/r.git (fetch)",
    "origin\thttps://github.com/me/r.git (push)",
    "upstream\tgit@github.com:org/r.git (fetch)",
    "upstream\tgit@github.com:org/r.git (push)",
    "backup\t/Volumes/disk/r.git (fetch)",
  ].join("\n");
  assert.deepEqual(parseGitHubRemotes(out), [
    { name: "origin", host: "github.com", repo: "me/r", url: "https://github.com/me/r.git" },
    { name: "upstream", host: "github.com", repo: "org/r", url: "git@github.com:org/r.git" },
  ]);
});

test("git remote -v: 部分クローンの remote（行の終わりの「 [blob:none]」）も読む", () => {
  const out = "origin\thttps://github.com/cli/cli (fetch) [blob:none]\norigin\thttps://github.com/cli/cli (push)\n";
  assert.deepEqual(parseGitHubRemotes(out), [{ name: "origin", host: "github.com", repo: "cli/cli", url: "https://github.com/cli/cli" }]);
});

const remote = (name: string, repo: string, host = "github.com"): GitHubRemote => ({ name, host, repo, url: `https://${host}/${repo}.git` });

test("自動で選ぶ連携先: gh repo set-default → upstream → origin → 最初のもの", () => {
  const remotes = [remote("origin", "me/r"), remote("upstream", "org/r"), remote("other", "x/r")];
  assert.equal(autoGitHubRemote(remotes, "other")?.name, "other");
  assert.equal(autoGitHubRemote(remotes, null)?.name, "upstream");
  assert.equal(autoGitHubRemote([remote("origin", "me/r"), remote("other", "x/r")], null)?.name, "origin");
  assert.equal(autoGitHubRemote([remote("other", "x/r")], null)?.name, "other");
  assert.equal(autoGitHubRemote([], null), null);
});

test("連携先: 選んだ remote（もうなければ自動）", () => {
  const remotes = [remote("origin", "me/r"), remote("upstream", "org/r")];
  assert.deepEqual(pickGitHubTarget(remotes, null, null), { host: "github.com", repo: "org/r" });
  assert.deepEqual(pickGitHubTarget(remotes, null, "origin"), { host: "github.com", repo: "me/r" });
  assert.deepEqual(pickGitHubTarget(remotes, null, "gone"), { host: "github.com", repo: "org/r" });
  assert.deepEqual(pickGitHubTarget([remote("upstream", "org/r")], null, null), { host: "github.com", repo: "org/r" });
  // ホストは連携先の remote のもの
  assert.deepEqual(pickGitHubTarget([remote("origin", "team/app", "ghe.example.com")], null, null), { host: "ghe.example.com", repo: "team/app" });
  assert.equal(pickGitHubTarget([], null, null), null);
});

test("プッシュ先のリポジトリ: プッシュする側の URL から読む。違うプッシュ先が 2 つ以上あるリモートと、GitHub でないものは入れない", () => {
  const out = [
    "origin\thttps://github.com/org/r.git (fetch) [blob:none]",
    "origin\tgit@github.com:me/r.git (push)",
    "two\thttps://github.com/org/r.git (fetch)",
    "two\thttps://github.com/org/r.git (push)",
    "two\thttps://github.com/me/r.git (push)",
    "two\thttps://github.com/org/r.git (push)",
    "mirror\thttps://github.com/Org/r.git (push)",
    "names\thttps://github.com/org/r.git (push)",
    "names\thttps://github.com/org/copy.git (push)",
    "mirror\thttps://gitlab.com/x/r.git (push)",
    "local\thttps://github.com/org/r.git (fetch)",
    "local\t/Volumes/disk/r.git (push)",
  ].join("\n");
  assert.deepEqual([...parsePushRepos(out)], [["origin", "me/r"], ["mirror", "Org/r"]]);
});

test("プッシュ先のリポジトリ: 443 番の SSH は github.com。SSH の別名のホストは、取ってくる側と同じリポジトリのときだけ同じものとみなし、ほかのサービスの写しは取り違えない", () => {
  const pushed = (push: string, fetch = "https://github.com/org/r.git") => parsePushRepos(`origin\t${fetch} (fetch)\norigin\t${push} (push)`).get("origin") ?? null;
  assert.equal(pushed("ssh://git@ssh.github.com:443/me/r.git"), "me/r");
  assert.equal(pushed("git@github-work:org/r.git"), "org/r");
  assert.equal(pushed("git@github.com-work:Org/R.git"), "org/r");
  assert.equal(pushed("ssh://git@github-work/org/r.git"), "org/r");
  assert.equal(pushed("git@work.github.com:org/r.git"), "org/r");
  assert.equal(pushed("git@github.example.com:org/r.git"), null);
  assert.equal(pushed("git@github-work:me/r.git"), null);
  assert.equal(pushed("git@github-work:org/r.git", "/Volumes/disk/r.git"), null);
  assert.equal(pushed("git@gitlab.com:org/r.git"), null);
  assert.equal(pushed("https://intranet/org/r.git"), null);
});

test("PR の head: 連携先そのものか、fork の持ち主。持ち主が同じで名前の違うリポジトリは、gh に渡し分けられないので決めない", () => {
  assert.deepEqual(prHeadOf("org/r", "Org/R"), { fork: null });
  assert.deepEqual(prHeadOf("org/r", "me/renamed"), { fork: "me" });
  assert.equal(prHeadOf("org/r", "org/r-fork"), null);
});

test("ブランチの連携先: head はプッシュ先で決め、決められなければ連携先とみなさない。連携先を読めなければ、2 つ以上のときは持ち主だけを読む。Git が失敗したら投げる", async () => {
  const { dir, git } = gitRepo({ files: { "a.txt": "a\n" } });
  assert.deepEqual(await resolveBranchTarget(dir, null, "main"), { target: null, head: null });
  git("remote", "add", "origin", "https://github.com/org/r.git");
  assert.deepEqual(await resolveBranchTarget(dir, null, "main"), { target: gh("org/r"), head: { fork: null } });
  git("config", "remote.origin.pushurl", "git@github.com:me/r.git");
  assert.deepEqual(await resolveBranchTarget(dir, null, "main"), { target: gh("org/r"), head: { fork: "me" } });
  git("config", "remote.origin.pushurl", "/Volumes/disk/r.git");
  assert.deepEqual(await resolveBranchTarget(dir, null, "main"), { target: gh("org/r"), head: null });
  git("config", "--unset", "remote.origin.pushurl");
  git("remote", "set-url", "origin", "gh-work:me/r.git");
  assert.deepEqual(await resolveBranchTarget(dir, null, "main"), { target: null, head: { fork: null } });
  git("remote", "add", "upstream", "gh-work:org/r.git");
  assert.deepEqual(await resolveBranchTarget(dir, null, "main"), { target: null, head: { owner: "me" } });
  // 「.」の入った別名も、名前から GitHub と分かれば持ち主を読む。ほかのサービスかもしれなければ決めない
  for (const [url, head] of [["git@work.github.com:me/r.git", { owner: "me" }], ["git@github.work:me/r.git", { owner: "me" }], ["https://github.example.com/me/r.git", { owner: "me" }], ["git@gitlab.com:me/r.git", null], ["git@notgithub.com:me/r.git", null]] as const) {
    git("remote", "set-url", "origin", url);
    assert.deepEqual(await resolveBranchTarget(dir, null, "main"), { target: null, head }, url);
  }
  await assert.rejects(readPrHeads(tempDir(), gh("org/r"), ["main"]));
});

test("gh のアカウント: gh auth status --json hosts のそのホストの分（既定は github.com。有効なもの・使えるか）。読めなければ空", () => {
  const json = JSON.stringify({
    hosts: {
      "github.com": [
        { state: "success", active: true, login: "me" },
        { state: "error", active: false, login: "old" },
        { state: "success", active: false, login: "work" },
      ],
      "ghe.example.com": [{ state: "success", active: true, login: "corp" }],
    },
  });
  assert.deepEqual(parseGhAccounts(json), [
    { login: "me", active: true, ok: true },
    { login: "old", active: false, ok: false },
    { login: "work", active: false, ok: true },
  ]);
  assert.deepEqual(parseGhAccounts(json, "GHE.example.com"), [{ login: "corp", active: true, ok: true }]);
  assert.deepEqual(parseGhAccounts(json, "other.example.com"), []);
  assert.deepEqual(parseGhAccounts("not json"), []);
});

test("マージ先を探すのに足すリモート: 選んだもの・gh で決めたものは確か。最後の手段で選んだだけのものは、origin か upstream があれば確かでない", async () => {
  const { dir, git } = gitRepo({ files: { "a.txt": "a\n" } });
  assert.equal(await linkedRemoteOf(dir, null), null);
  git("remote", "add", "company", "https://github.com/acme/app.git");
  assert.deepEqual(await linkedRemoteOf(dir, null), { name: "company", sure: true }, "ほかになければ、これが連携先");
  git("remote", "add", "origin", "https://gitlab.com/me/app.git");
  assert.deepEqual(await linkedRemoteOf(dir, null), { name: "company", sure: false });
  assert.deepEqual(await linkedRemoteOf(dir, "company"), { name: "company", sure: true });
  git("config", "remote.company.gh-resolved", "base");
  assert.deepEqual(await linkedRemoteOf(dir, null), { name: "company", sure: true });
});
