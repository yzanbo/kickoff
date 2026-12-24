// ブランチだけを消す・ゴミ箱から戻す: 戻し方の決まり（表の全部の行）と、消してから戻すまでの一往復（一時の Git とゴミ箱で確かめる）
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import { errorOf, setup } from "@/app/core/testing/testServer";
import { trashRef } from "@/features/git/core/index";
import { gitRepo } from "@/foundation/core/testing/gitRepo";
import { shaOf as tipOf } from "@/foundation/core/workplace/reads";
import { restorePlan, type RestoreFacts } from "./branchTrash";

type Ctx = ReturnType<typeof setup>;

const facts = (patch: Partial<RestoreFacts>): RestoreFacts => ({ item: "branch", branch: "feat", saved: "a", now: null, contains: false, ...patch });

test("restorePlan: ブランチだけの件は、なければ作り、控えを含んでいれば何もせず、含まなければ断る。外れていた件は新しい名前で作る", () => {
  assert.equal(restorePlan(facts({})), "create");
  assert.equal(restorePlan(facts({ now: "a", contains: true })), "already");
  assert.equal(restorePlan(facts({ now: "b", contains: true })), "already");
  assert.equal(restorePlan(facts({ now: "b" })), "refuse");
  assert.equal(restorePlan(facts({ branch: null })), "new_name");
});

test("restorePlan: フォルダごとの件は、控えと違う先のブランチがあれば断る（控えを含んでいても、フォルダの中身と先がそろわない）。控えがなければそのまま戻す", () => {
  const worktree = (patch: Partial<RestoreFacts>) => restorePlan(facts({ item: "worktree", ...patch }));
  assert.equal(worktree({}), "create");
  assert.equal(worktree({ saved: null }), "create");
  assert.equal(worktree({ now: "a", contains: true }), "as_is");
  assert.equal(worktree({ now: "b", contains: true }), "refuse");
  assert.equal(worktree({ now: "b" }), "refuse");
  assert.equal(worktree({ saved: null, now: "b" }), "as_is");
});

/** main と、1 コミット進んだ feat のあるプロジェクト */
function projectWithFeat() {
  const ctx = setup({ features: ["worktrees"] });
  const { dir: repo, git } = gitRepo({ dir: ctx.project.repo_path, files: { "a.txt": "a\n" } });
  const commitOn = (parent: string, message: string) => git("commit-tree", `${parent}^{tree}`, "-p", parent, "-m", message).trim();
  const tip = commitOn("main", "feat の 1");
  git("branch", "feat", tip);
  const shaOf = (ref: string) => git("for-each-ref", "--format=%(objectname)", ref).trim();
  return { ctx, repo, git, commitOn, tip, shaOf };
}
const restore = (ctx: Ctx, itemId: string) => ctx.api("POST /api/trash/:itemId/restore", { params: { itemId }, body: {} });
/** 見せた先（省けば、いまの先）のブランチだけを消す */
const removeBranch = async (ctx: Ctx, branch: string, seenTip: string | null = null) =>
  ctx.worktreeRemoval.removeBranch(ctx.project, branch, { seenTip: seenTip ?? (await tipOf(ctx.project.repo_path, `refs/heads/${branch}`)), windowId: null });

test("ブランチだけを消すとゴミ箱に 1 件入り、git の掃除のあとでも同じコミットに戻せる。ワークツリーは作らない", async () => {
  const { ctx, git, tip, shaOf } = projectWithFeat();
  await removeBranch(ctx, "feat");
  assert.equal(shaOf("refs/heads/feat"), "");
  const [item] = ctx.trashBin.items.list(ctx.project.id);
  assert.deepEqual([item.kind, item.label, item.details], ["branch", "ブランチ feat（取り込んでいないコミット 1 個）", { branch: "feat", tip }]);
  git("reflog", "expire", "--expire=now", "--all");
  git("gc", "-q", "--prune=now");

  assert.deepEqual(await restore(ctx, item.id), { status: 200, body: { path: null, renamed: false, note: "ブランチ「feat」を作りました" } });
  assert.equal(shaOf("refs/heads/feat"), tip);
  assert.equal(shaOf(trashRef(item.id, "branch")), "", "控えの参照は残さない");
  assert.equal(git("worktree", "list", "--porcelain").match(/^worktree /gm)?.length, 1);
});

test("同じブランチを 2 回消した件は、片方を戻したあと、もう片方を戻してもブランチを動かさない。含まないコミットの件は断って控えを残す", async () => {
  const { ctx, git, commitOn, tip, shaOf } = projectWithFeat();
  await removeBranch(ctx, "feat");
  const older = ctx.trashBin.items.list(ctx.project.id)[0].id;
  const next = commitOn(tip, "feat の 2");
  git("branch", "feat", next);
  await removeBranch(ctx, "feat");
  const newer = ctx.trashBin.items.list(ctx.project.id).find((i) => i.id !== older)!.id;

  assert.equal((await restore(ctx, newer)).status, 200);
  const again = await restore(ctx, older);
  assert.equal(again.status, 200);
  assert.match(JSON.stringify(again.body), /もう戻っています/);
  assert.equal(shaOf("refs/heads/feat"), next);

  await removeBranch(ctx, "feat");
  const [kept] = ctx.trashBin.items.list(ctx.project.id);
  git("branch", "feat", "main");
  const refused = await restore(ctx, kept.id);
  assert.equal(refused.status, 409);
  assert.match(errorOf(refused), /同じ名前のブランチ「feat」が、別のコミットにあります/);
  assert.equal(shaOf("refs/heads/feat"), shaOf("refs/heads/main"));
  assert.equal(shaOf(trashRef(kept.id, "branch")), next);
  assert.ok(ctx.trashBin.items.get(kept.id));
});

test("取り出している作業場所があるブランチ・ないブランチは消さず、ゴミ箱にも残さない。消す途中で断られたら控えを取り消す", async () => {
  const { ctx, repo, git, tip, shaOf } = projectWithFeat();
  await assert.rejects(removeBranch(ctx, "main"), /取り出しているので消せません/);
  // git switch MAIN と打つと、作業場所の答えも「MAIN」になる（Mac では同じブランチ）
  git("symbolic-ref", "HEAD", "refs/heads/MAIN");
  await assert.rejects(removeBranch(ctx, "main"), /取り出しているので消せません/);
  await assert.rejects(removeBranch(ctx, "nothing"), /見つかりません/);
  // 参照を書きかけの印があると、git はブランチを消せない
  fs.writeFileSync(path.join(repo, ".git", "refs", "heads", "feat.lock"), "");
  await assert.rejects(removeBranch(ctx, "feat"));
  fs.rmSync(path.join(repo, ".git", "refs", "heads", "feat.lock"));
  await assert.rejects(removeBranch(ctx, "feat", shaOf("refs/heads/main")), /確かめたあとで、ブランチ「feat」のコミットが変わりました/);
  assert.equal(shaOf("refs/heads/feat"), tip);
  assert.deepEqual(ctx.trashBin.items.list(ctx.project.id), []);
  assert.equal(git("for-each-ref", "refs/kickoff/trash").trim(), "");
});

test("控えに入れたあとで、ほかがブランチを先に消していたら、消えたものとして、件と控えを残す", async () => {
  const { ctx, git, tip, shaOf } = projectWithFeat();
  const add = ctx.trashBin.addRecord.bind(ctx.trashBin);
  ctx.trashBin.addRecord = (item) => {
    git("branch", "-D", "feat");
    return add(item);
  };
  assert.deepEqual(await removeBranch(ctx, "feat"), { warning: null });
  const [item] = ctx.trashBin.items.list(ctx.project.id);
  assert.equal(shaOf(trashRef(item.id, "branch")), tip);
  assert.equal((await restore(ctx, item.id)).status, 200);
  assert.equal(shaOf("refs/heads/feat"), tip);
});

test("フォルダのないワークツリーを片付けた件は、ブランチだけが戻る。ブランチから外れていたら、新しい名前のブランチで戻る", async () => {
  const { ctx, repo, git, commitOn, tip, shaOf } = projectWithFeat();
  const lost = commitOn("main", "外れたコミット");
  git("worktree", "add", "-q", `${repo}-feat`, "feat");
  git("worktree", "add", "-q", "--detach", `${repo}-detached`, lost);
  for (const name of ["feat", "detached"]) {
    fs.rmSync(`${repo}-${name}`, { recursive: true });
    const { body: list } = await ctx.api("GET /api/projects/:projectId/git/worktrees", { params: { projectId: ctx.project.id } });
    const gone = list.find((w) => path.basename(w.path).endsWith(`-${name}`))!;
    const res = await ctx.api("POST /api/projects/:projectId/git/worktrees/remove", { params: { projectId: ctx.project.id }, body: { path: gone.path, force: true, delete_branch: true } });
    assert.equal(res.status, 200, JSON.stringify(res.body));
  }
  const items = ctx.trashBin.items.list(ctx.project.id);
  assert.deepEqual(items.map((i) => i.kind), ["branch", "branch"]);
  const detached = items.find((i) => i.label.includes(lost.slice(0, 7)))!;
  assert.ok(detached, items.map((i) => i.label).join(" / "));
  for (const item of items) assert.equal((await restore(ctx, item.id)).status, 200);
  assert.equal(shaOf("refs/heads/feat"), tip);
  assert.equal(shaOf(`refs/heads/restored-${lost.slice(0, 7)}`), lost);
  assert.equal(fs.existsSync(`${repo}-feat`), false);
});
