import assert from "node:assert/strict";
import { test } from "vitest";
import { defaultGitHubFilter } from "@shared/github/searchQuery";
import { githubBodyUrl, githubImageSource, githubItemRef, githubListUrl, githubRepoUrl } from "./githubLinks";

test("githubItemRef: 同じリポジトリの issue・PR は種類と番号（後ろの /files・#… は問わない。持ち主/名前の大文字・小文字は区別しない）", () => {
  assert.deepEqual(githubItemRef("https://github.com/o/r/issues/12", "o/r"), { kind: "issue", number: 12 });
  assert.deepEqual(githubItemRef("https://github.com/o/r/pull/5", "o/r"), { kind: "pr", number: 5 });
  assert.deepEqual(githubItemRef("https://github.com/o/r/pull/5/files#diff-1", "o/r"), { kind: "pr", number: 5 });
  assert.deepEqual(githubItemRef("https://github.com/O/R/issues/3#issuecomment-9", "o/r"), { kind: "issue", number: 3 });
});

test("githubItemRef: ほかのリポジトリ・issue / PR でないページ・リポジトリが分からないときは null（外のブラウザで開く）", () => {
  assert.equal(githubItemRef("https://github.com/x/y/issues/12", "o/r"), null);
  assert.equal(githubItemRef("https://github.com/o/r/commit/abc", "o/r"), null);
  assert.equal(githubItemRef("https://github.com/o/r/issues", "o/r"), null);
  assert.equal(githubItemRef("https://example.com/o/r/issues/1", "o/r"), null);
  assert.equal(githubItemRef("https://github.com/o/r/issues/1", ""), null);
  assert.equal(githubItemRef("https://github.com/o/r-other/issues/1", "o/r"), null);
});

test("githubItemRef: ホストも同じものだけ（GitHub Enterprise ならそのホスト。既定は github.com）", () => {
  assert.deepEqual(githubItemRef("https://ghe.example.com/o/r/pull/5", "o/r", "GHE.example.com"), { kind: "pr", number: 5 });
  assert.equal(githubItemRef("https://github.com/o/r/pull/5", "o/r", "ghe.example.com"), null);
  assert.equal(githubItemRef("https://ghe.example.com/o/r/pull/5", "o/r"), null);
});

test("githubRepoUrl・githubListUrl: リポジトリのページと、いまの絞り込みの一覧のページ（issue は /issues・PR は /pulls。repo: は外す）", () => {
  assert.equal(githubRepoUrl("github.com", "o/r"), "https://github.com/o/r");
  assert.equal(githubRepoUrl("GHE.example.com", "o/r"), "https://ghe.example.com/o/r");
  assert.equal(githubListUrl("github.com", "o/r", defaultGitHubFilter("issue")), `https://github.com/o/r/issues?q=${encodeURIComponent("is:issue is:open sort:updated-desc")}`);
  const pr = { ...defaultGitHubFilter("pr"), state: "merged" as const, labels: ["bug fix"], text: "login" };
  assert.equal(githubListUrl("github.com", "o/r", pr), `https://github.com/o/r/pulls?q=${encodeURIComponent('is:pr is:merged label:"bug fix" sort:updated-desc login')}`);
});

test("githubImageSource: 連携先のリポジトリのファイルの画像だけコアのルートから読む", () => {
  const place = { host: "github.com", repo: "o/r", projectId: 3, url: "https://github.com/o/r/issues/5" };
  const raw = "https://github.com/O/r/raw/main/a.png";
  assert.equal(githubImageSource(place, raw), `/api/projects/3/github/image?url=${encodeURIComponent(raw)}`);
  assert.equal(githubImageSource(place, "https://github.com/x/y/raw/main/a.png"), "https://github.com/x/y/raw/main/a.png");
  assert.equal(githubImageSource(place, "https://private-user-images.githubusercontent.com/1/a.png?jwt=e"), "https://private-user-images.githubusercontent.com/1/a.png?jwt=e");
  assert.equal(githubImageSource({ ...place, projectId: null }, raw), raw);
  assert.equal(githubImageSource({ ...place, repo: null }, raw), raw);
});

test("githubBodyUrl: 相対の形は issue・PR のページからの URL（ブラウザと同じ読み方）、/… はホストの URL", () => {
  const place = { host: "github.com", repo: "o/r", projectId: 3, url: "https://github.com/o/r/pull/86" };
  assert.equal(githubBodyUrl(place, "../blob/main/x.md"), "https://github.com/o/r/blob/main/x.md");
  assert.equal(githubBodyUrl(place, "87"), "https://github.com/o/r/pull/87");
  assert.equal(githubBodyUrl(place, "../../r2/pull/1"), "https://github.com/o/r2/pull/1");
  assert.equal(githubBodyUrl(place, "../raw/main/a.png"), "https://github.com/o/r/raw/main/a.png");
  assert.equal(githubBodyUrl(place, "/o/r/issues/3"), "https://github.com/o/r/issues/3");
  // Enterprise はそのホスト
  assert.equal(githubBodyUrl({ ...place, host: "ghe.example.com", url: "https://ghe.example.com/o/r/issues/2" }, "../pull/9"), "https://ghe.example.com/o/r/pull/9");
  // 相対の形で指した同じリポジトリの issue・PR は、中で開く見分けに乗る
  assert.deepEqual(githubItemRef(githubBodyUrl(place, "../issues/12"), "o/r"), { kind: "issue", number: 12 });
});

test("githubBodyUrl: スキームの付いたもの・//…・#…・空白や見えない文字を含む形・基準の分からない相対の形はそのまま", () => {
  const place = { host: "github.com", repo: "o/r", projectId: 3, url: "https://github.com/o/r/issues/5" };
  for (const v of ["https://example.com/a", "mailto:a@example.com", "javascript:alert(1)", "//example.com/a", "#heading", "", "../a b.md", "../a\nb.md", "../a\u200bb.md"]) {
    assert.equal(githubBodyUrl(place, v), v);
  }
  assert.equal(githubBodyUrl({ ...place, url: null }, "../blob/main/x.md"), "../blob/main/x.md");
  assert.equal(githubBodyUrl({ ...place, url: "not a url" }, "../blob/main/x.md"), "../blob/main/x.md");
});
