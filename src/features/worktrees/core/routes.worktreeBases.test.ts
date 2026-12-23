// 新しいワークツリーの元: 一覧・選んだ元から作る・何から作ったかの記録（作る・取り出す・名前を変える・消す・同じリポジトリの別のプロジェクト）
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { onTestFinished, test } from "vitest";
import type { WorktreeBase } from "@shared/foundation/worktreeBase";
import { setup } from "@/app/core/testing/testServer";
import { bareRemote, gitIn, gitRepo } from "@/foundation/core/testing/gitRepo";

const local = (branch: string): WorktreeBase => ({ kind: "branch", ref: `refs/heads/${branch}` });

/** main（web フォルダがある）と、その先に 1 コミット進んだ base。いまは main */
function setupBases() {
  const ctx = setup({ features: ["worktrees"] });
  const { dir } = gitRepo({ dir: ctx.project.repo_path, files: { "a.txt": "a\n", "web/b.txt": "b\n" } });
  const git = gitIn(dir);
  git("checkout", "-q", "-b", "base");
  git("commit", "-q", "--allow-empty", "-m", "base", "--date", "2030-01-01T00:00:00Z");
  git("checkout", "-q", "main");
  const params = { projectId: ctx.project.id };
  const key = fs.realpathSync(path.join(dir, ".git"));
  return {
    ...ctx,
    dir,
    git,
    sha: (ref: string) => git("rev-parse", ref).trim(),
    bases: (worktree?: string) => ctx.api("GET /api/projects/:projectId/git/worktree-bases", { params, query: { worktree } }),
    create: (branch: string, base?: WorktreeBase, projectId = ctx.project.id) => ctx.api("POST /api/projects/:projectId/git/worktrees", { params: { projectId }, body: { branch, base } }),
    row: (branch: string) => ctx.store.worktreeBases.get(key, branch),
    rename: (from: string, to: string) => ctx.api("POST /api/projects/:projectId/git/branch-action", { params, query: {}, body: { action: "rename_branch", branch: from, name: to } }),
    /** ワークツリーだけを外す（ブランチは残す） */
    detach: (list: { path: string; branch: string | null }[], branch: string) => git("worktree", "remove", "--force", list.find((w) => w.branch === branch)!.path),
  };
}

test("元の一覧: 手元とリモートのブランチと、その作業場所のはじめの元（リモートの HEAD は出さない）", async () => {
  const { dir, git, sha, bases, create } = setupBases();
  git("remote", "add", "origin", bareRemote(dir));
  git("fetch", "-q", "origin");
  git("remote", "set-head", "origin", "main");
  const main = (await bases()).body;
  assert.deepEqual([...main.refs].sort(), ["refs/heads/base", "refs/heads/main", "refs/remotes/origin/base", "refs/remotes/origin/main"]);
  assert.deepEqual(main.initial, local("main"));
  assert.deepEqual(main.in_use, ["refs/heads/main"], "本体が使っている");
  const made = (await create("feat/x", local("base"))).body.find((w) => w.branch === "feat/x")!;
  assert.deepEqual((await bases(made.path)).body.initial, local("feat/x"));
  assert.deepEqual((await bases(made.path)).body.in_use, ["refs/heads/main"], "決まった置き場所のワークツリーは、そのまま使える");
  gitIn(made.path)("checkout", "-q", "--detach");
  assert.deepEqual((await bases(made.path)).body.initial, { kind: "commit", sha: sha("base") });
});

test("選んだ元から作り、省けば本体のブランチから作る。何から作ったかを覚える", async () => {
  const { sha, project, create, row } = setupBases();
  assert.equal((await create("feat/x", local("base"))).status, 201);
  assert.equal(sha("feat/x"), sha("base"));
  const { created_at, ...x } = row("feat/x")!;
  assert.ok(created_at);
  assert.deepEqual(x, { repo: x.repo, branch: "feat/x", project_id: project.id, base_ref: "refs/heads/base", base_sha: sha("base"), in_default: false, merged: null });
  assert.equal((await create("feat/y")).status, 201);
  assert.equal(sha("feat/y"), sha("main"));
  assert.deepEqual([row("feat/y")?.base_ref, row("feat/y")?.in_default], ["refs/heads/main", true]);
});

test("元を覚えたあとにも、一覧が変わったことを知らせる（先に届いた知らせで取り直した一覧には、元の様子が付いていない）", async () => {
  const { bus, create, row } = setupBases();
  const recorded: boolean[] = [];
  onTestFinished(bus.subscribe((e) => void (e.type === "worktrees_changed" && recorded.push(row("feat/x") !== undefined))));
  await create("feat/x", local("base"));
  assert.equal(recorded.at(-1), true);
});

test("いまの様子と食い違えば作らずに 409、元の形が違えば 400", async () => {
  const { git, create } = setupBases();
  assert.equal((await create("gone", { kind: "checkout" })).status, 409);
  git("branch", "other", "main");
  assert.equal((await create("other", local("base"))).status, 409);
  assert.equal((await create("feat/x", local("nothing"))).status, 400);
  assert.equal((await create("feat/x", { kind: "branch", ref: "base" })).status, 400);
  assert.equal(git("branch", "--list", "feat/x", "gone").trim(), "");
});

test("大文字・小文字だけ違う名前と、本体が使っているブランチは、作らずに 409", async () => {
  const { git, create, sha } = setupBases();
  const before = sha("main");
  for (const [name, base] of [["Main", local("main")], ["BASE", undefined], ["Main", { kind: "checkout" }]] as [string, WorktreeBase | undefined][]) {
    const res = await create(name, base);
    assert.equal(res.status, 409);
    assert.match((res.body as unknown as { error: string }).error, /大文字・小文字だけが違います/);
  }
  const used = await create("main", { kind: "checkout" });
  assert.equal(used.status, 409);
  assert.match((used.body as unknown as { error: string }).error, /「main」は本体で使っている/);
  assert.equal(git("worktree", "list").trim().split("\n").length, 1);
  assert.equal(sha("main"), before);
});

test("同じ名前で作り直すと書き換え、コミットから作ると消す", async () => {
  const { git, sha, create, row, detach } = setupBases();
  detach((await create("feat/x", local("base"))).body, "feat/x");
  git("branch", "-D", "feat/x");
  assert.equal(row("feat/x")?.base_ref, "refs/heads/base");
  detach((await create("feat/x", local("main"))).body, "feat/x");
  assert.equal(row("feat/x")?.base_ref, "refs/heads/main");
  git("branch", "-D", "feat/x");
  assert.equal((await create("feat/x", { kind: "commit", sha: sha("base") })).status, 201);
  assert.equal(row("feat/x"), undefined);
});

test("もうあるブランチを取り出したら、元のコミットを含む間は残し、名前を使い回した別のブランチなら消す", async () => {
  const { git, create, row, detach } = setupBases();
  detach((await create("feat/x", local("base"))).body, "feat/x");
  detach((await create("feat/x", { kind: "checkout" })).body, "feat/x");
  assert.equal(row("feat/x")?.base_ref, "refs/heads/base");
  git("branch", "-f", "feat/x", "main");
  assert.equal((await create("feat/x", { kind: "checkout" })).status, 201);
  assert.equal(row("feat/x"), undefined);
});

test("履歴でブランチの名前を変えると、そのブランチの記録と、それを元にした記録の両方を書き直す", async () => {
  const { create, row, rename } = setupBases();
  await create("feat/x", local("base"));
  await create("feat/y", local("feat/x"));
  assert.equal((await rename("feat/x", "feat/z")).status, 200);
  assert.equal(row("feat/x"), undefined);
  assert.equal(row("feat/z")?.base_ref, "refs/heads/base");
  assert.equal(row("feat/y")?.base_ref, "refs/heads/feat/z");
  assert.equal((await rename("base", "base2")).status, 200);
  assert.equal(row("feat/z")?.base_ref, "refs/heads/base2");
});

test("同じリポジトリの中の別のプロジェクトから作っても同じ行になり、作ったプロジェクトを消すと一緒に消える", async () => {
  const { store, dir, create, row } = setupBases();
  const web = store.projects.create({ name: "web", repo_path: path.join(dir, "web"), provider: "claude" });
  assert.equal((await create("feat/web", local("base"), web.id)).status, 201);
  assert.equal(row("feat/web")?.project_id, web.id);
  store.db.prepare("DELETE FROM projects WHERE id = ?").run(web.id);
  assert.equal(row("feat/web"), undefined);
});

test("ブランチごとゴミ箱へ入れて戻しても、何から作ったかを覚えている", async () => {
  const { api, project, create, row } = setupBases();
  const made = (await create("feat/x", local("base"))).body.find((w) => w.branch === "feat/x")!;
  const before = row("feat/x");
  const params = { projectId: project.id };
  assert.equal((await api("POST /api/projects/:projectId/git/worktrees/remove", { params, body: { path: made.path, delete_branch: true } })).status, 200);
  const [item] = (await api("GET /api/projects/:projectId/trash", { params })).body;
  assert.equal((await api("POST /api/trash/:itemId/restore", { params: { itemId: item.id }, body: {} })).status, 200);
  assert.deepEqual(row("feat/x"), before);
  const back = (await api("GET /api/projects/:projectId/git/worktrees", { params })).body.find((w) => w.branch === "feat/x");
  assert.equal(back?.base?.name, "base");
});

test("元の一覧: 使っているブランチは、作業場所の答えの綴りが違っていても、一覧と同じ綴りで返す", async () => {
  const { git, bases } = setupBases();
  git("config", "core.ignorecase", "true");
  git("symbolic-ref", "HEAD", "refs/heads/Main");
  assert.deepEqual((await bases()).body.in_use, ["refs/heads/main"]);
});
