// API のテスト: 同じ名前のブランチ・リモートのブランチ・タグがあるときに、画面で選んだものを使う（共通の準備は testing/testServer.ts）
import assert from "node:assert/strict";
import { test } from "vitest";
import { setup } from "@/app/core/testing/testServer";
import { bareRemote, cloneOf, commitFile, gitRepo } from "@/foundation/core/testing/gitRepo";

/**
 * 手元のブランチ topic・origin/topic、リモートのブランチ origin/topic、タグ topic が、どれも違うコミットを指すリポジトリ。
 * どのコミットも、件名（local・slashed・remote・tagged）で見分ける
 */
function sameNames() {
  const { call, project } = setup({ features: ["git"] });
  const { dir, git } = gitRepo({ dir: project.repo_path, files: { "a.txt": "one\n" } });
  const refs = { local: "refs/heads/topic", slashed: "refs/heads/origin/topic", remote: "refs/remotes/origin/topic", tagged: "refs/tags/topic" };
  for (const [name, ref] of Object.entries(refs)) {
    git("switch", "-q", "--detach", "main");
    commitFile(dir, `${name}.txt`, `${name}\n`, name);
    git("update-ref", ref, "HEAD");
  }
  git("switch", "-q", "main");
  const base = `/api/projects/${project.id}/git`;
  return {
    git,
    refs,
    call,
    base,
    act: (body: Record<string, unknown>) => call("POST", `${base}/branch-action`, body),
    subjectOf: (ref: string) => git("log", "-1", "--format=%s", ref).trim(),
    /** main から分かれた、コミット 1 つのブランチ work に切り替える */
    startWork: () => {
      git("switch", "-q", "-C", "work", "main");
      commitFile(dir, "work.txt", "work\n", "work");
    },
  };
}

test("同じ名前: マージ・リベース・ブランチとタグの作成・チェックアウトは、完全な名前で選んだものを使う", async () => {
  const { refs, act, call, base, subjectOf, startWork } = sameNames();
  for (const [name, ref] of Object.entries(refs)) {
    startWork();
    const preview = (await call("GET", `${base}/merge-preview?branch=${encodeURIComponent(ref)}`)).body;
    assert.deepEqual(preview, { up_to_date: false, fast_forward: false, conflicts: [] }, name);
    assert.equal((await act({ action: "merge", branch: ref })).status, 200, name);
    assert.equal(subjectOf("HEAD^2"), name);

    startWork();
    assert.equal((await act({ action: "rebase", branch: ref })).status, 200, name);
    assert.equal(subjectOf("HEAD^"), name);

    assert.equal((await act({ action: "create_branch", name: `from-${name}`, from: ref, checkout: false })).status, 200, name);
    assert.equal(subjectOf(`refs/heads/from-${name}`), name);
    assert.equal((await act({ action: "create_tag", name: `at-${name}`, at: ref, message: null, push: false })).status, 200, name);
    assert.equal(subjectOf(`refs/tags/at-${name}`), name);
  }
  const detached = await act({ action: "checkout_detached", ref: refs.tagged });
  assert.deepEqual([detached.body.status.branch, subjectOf("HEAD")], [null, "tagged"]);
});

test("マージのコミットの文は、短い名前のままにする（読み違える名前だけ、見分けの付く名前にする）", async () => {
  const { git, refs, act, subjectOf, startWork } = sameNames();
  git("branch", "alone", refs.local);
  git("update-ref", "refs/remotes/origin/lone", refs.remote);
  git("tag", "v1", refs.tagged);
  const messageOf = async (ref: string) => {
    startWork();
    assert.equal((await act({ action: "merge", branch: ref })).status, 200, ref);
    return subjectOf("HEAD").replace(/ into work$/, "");
  };
  assert.equal(await messageOf("refs/heads/alone"), "Merge branch 'alone'");
  assert.equal(await messageOf("refs/remotes/origin/lone"), "Merge remote-tracking branch 'origin/lone'");
  assert.equal(await messageOf("refs/tags/v1"), "Merge tag 'v1'");
  assert.equal(await messageOf(refs.local), "Merge branch 'heads/topic'");
});

test("履歴: ブランチ・タグは完全な名前で返す（一覧・ファイルの履歴・コミットの詳細）", async () => {
  const { git, refs, call, base } = sameNames();
  git("switch", "-q", "topic");
  for (const ref of [refs.slashed, refs.remote, refs.tagged]) git("update-ref", ref, "HEAD");
  const hash = git("rev-parse", "HEAD").trim();
  const expected = ["HEAD -> refs/heads/topic", refs.slashed, refs.remote, "tag: refs/tags/topic"].sort();
  const refsIn = (commits: { hash: string; refs: string[] }[]) => commits.find((c) => c.hash === hash)?.refs.slice().sort();
  assert.deepEqual(refsIn((await call("GET", `${base}/log`)).body.commits), expected);
  assert.deepEqual(refsIn((await call("GET", `${base}/log?path=local.txt`)).body.commits), expected);
  assert.deepEqual(refsIn([(await call("GET", `${base}/commits/${hash}`)).body]), expected);
});

test("プル: リモートに同じ名前のタグがあっても、いまのブランチに取り込むのはリモートのブランチ", async () => {
  const { call, project } = setup({ features: ["git"] });
  const { git } = gitRepo({ dir: project.repo_path, files: { "a.txt": "one\n" } });
  const remote = bareRemote();
  git("remote", "add", "origin", remote);
  git("push", "-q", "-u", "origin", "main");
  const other = cloneOf(remote);
  commitFile(other.dir, "branch.txt", "b\n", "ブランチの分");
  other.git("push", "-q", "origin", "main");
  other.git("switch", "-q", "--detach", "HEAD^");
  commitFile(other.dir, "tag.txt", "t\n", "タグの分");
  other.git("push", "-q", "origin", "HEAD:refs/tags/main");

  assert.equal((await call("POST", `/api/projects/${project.id}/git/branch-action`, { action: "pull", branch: "main" })).status, 200);
  assert.equal(git("log", "-1", "--format=%s", "refs/heads/main").trim(), "ブランチの分");
});
