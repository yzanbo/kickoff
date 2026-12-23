// gh の応答の読み方
import assert from "node:assert/strict";
import { test } from "vitest";
import { gitRepo } from "@/foundation/core/testing/gitRepo";
import { askMergedPullRequest, toPullRequestInfo, withClosingRefs } from "./pulls";
import { fakeGh } from "./testing/fakeGh";

test("PR の JSON: gh の camelCase（isDraft）を API の is_draft にする（ないときは下書きでない）", () => {
  const base = { number: 3, url: "https://github.com/o/r/pull/3", title: "直す", state: "OPEN" as const };
  assert.deepEqual(toPullRequestInfo({ ...base, isDraft: true }), { ...base, is_draft: true });
  assert.equal(toPullRequestInfo(base).is_draft, false);
});

test("PR の本文に Closes を足す: 終わりに 1 行ずつ・番号の順・書いてある番号（closes / fixes / resolves）は足さない・足すものがなければ null", () => {
  assert.equal(withClosingRefs("本文\n", [12, 3, 12]), "本文\n\nCloses #3\nCloses #12");
  assert.equal(withClosingRefs("", [5]), "Closes #5");
  assert.equal(withClosingRefs("Fixes #5 です", [5, 6]), "Fixes #5 です\n\nCloses #6");
  assert.equal(withClosingRefs("resolved #7", [7]), null);
  assert.equal(withClosingRefs("#7 のこと", [7]), "#7 のこと\n\nCloses #7");
  assert.equal(withClosingRefs("本文", []), null);
});

test("マージ済みの PR: 手元のブランチのプッシュ先からのものだけを、いちばん新しい 1 つ。プッシュ先を決められなければ、ほかの人の同じ名前の PR を取り込み済みとみなさない", async () => {
  const row = (number: number, login: string) => ({ number, url: `u${number}`, headRefOid: `sha${number}`, headRefName: "feat", headRepositoryOwner: { login }, isCrossRepository: login !== "org" });
  fakeGh([['"pr list "*', JSON.stringify([row(1, "me"), row(2, "Me"), row(3, "org")])]]);
  const { dir, git } = gitRepo({ files: { "a.txt": "a\n" } });
  git("remote", "add", "origin", "https://github.com/org/r.git");
  git("remote", "add", "fork", "https://github.com/me/r.git");
  git("branch", "feat");
  const ask = async () => (await askMergedPullRequest({ repo_path: dir, github_remote: "origin" }, "feat"))?.number ?? null;
  assert.equal(await ask(), 3);
  // fork の feat を追いかけている（手元の記録がなくなったあとの設定でも同じ）
  git("config", "branch.feat.remote", "fork");
  git("config", "branch.feat.merge", "refs/heads/feat");
  assert.equal(await ask(), 2);
  git("config", "remote.fork.pushurl", "/Volumes/disk/r.git");
  assert.equal(await ask(), null);
  // 連携先を読めない（SSH の別名だけ）ときは、gh の選ぶリポジトリの PR を、取り込み済みの証拠にしない
  git("remote", "remove", "fork");
  git("remote", "set-url", "origin", "gh-work:org/r.git");
  assert.equal(await ask(), null);
});
