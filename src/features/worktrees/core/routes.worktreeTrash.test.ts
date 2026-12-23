// ワークツリーを消すとフォルダごとゴミ箱へ: フォルダと git の管理フォルダを 1 件へ移す・途中で失敗したら元へ戻す
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import { errorOf, setup } from "@/app/core/testing/testServer";
import { trashRef } from "@/features/git/core/index";
import { gitIn, gitRepo } from "@/foundation/core/testing/gitRepo";

type Ctx = ReturnType<typeof setup>;

/** Git のプロジェクトにワークツリー（branch）を作り、その一番上と git の管理フォルダを返す */
async function worktreeOf(ctx: Ctx, branch: string) {
  const list = (await ctx.api("POST /api/projects/:projectId/git/worktrees", { params: { projectId: ctx.project.id }, body: { branch } })).body;
  const wt = list.find((w) => w.branch === branch)!;
  const admin = path.resolve(wt.root, /^gitdir:\s*(.+)$/m.exec(fs.readFileSync(path.join(wt.root, ".git"), "utf8"))![1].trim());
  return { wt, admin };
}

const remove = (ctx: Ctx, folder: string, body: { force?: boolean; delete_branch?: boolean } = {}) =>
  ctx.api("POST /api/projects/:projectId/git/worktrees/remove", { params: { projectId: ctx.project.id }, body: { path: folder, ...body } });
const trashList = async (ctx: Ctx) => (await ctx.api("GET /api/projects/:projectId/trash", { params: { projectId: ctx.project.id } })).body;
const worktreeList = (repo: string) => gitIn(repo)("worktree", "list", "--porcelain");

test("消すと、フォルダと git の管理フォルダがゴミ箱の 1 件へ移り（無視しているファイルも）、git の一覧から消える", async () => {
  const ctx = setup({ features: ["worktrees"] });
  const { dir: repo } = gitRepo({ dir: ctx.project.repo_path, files: { "a.txt": "a\n", ".gitignore": ".env\n" } });
  const { wt, admin } = await worktreeOf(ctx, "feat/t");
  fs.writeFileSync(path.join(wt.root, ".env"), "SECRET=1\n");
  fs.writeFileSync(path.join(wt.root, "a.txt"), "書きかけ\n");
  gitIn(wt.root)("add", "a.txt");
  const res = await remove(ctx, wt.path, { force: true, delete_branch: true });
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.worktrees.map((w) => w.main), [true]);
  assert.equal(res.body.cleanup_id, null, "後片付けがなければ始めない");
  assert.equal(fs.existsSync(wt.root), false);
  assert.equal(fs.existsSync(admin), false);
  assert.doesNotMatch(worktreeList(repo), /feat\/t/);
  assert.equal(gitIn(repo)("branch", "--list", "feat/t").trim(), "");
  const [item] = await trashList(ctx);
  assert.deepEqual([item.kind, item.origin, item.is_dir, item.label], ["worktree", wt.root, true, "ワークツリー feat/t（変更 1 ファイル）"]);
  // 中身はゴミ箱の置き場にそのまま（無視しているファイル・git の管理フォルダの索引も）
  const stored = await ctx.trashBin.storedOf(ctx.trashBin.items.get(item.id)!);
  assert.equal(fs.readFileSync(path.join(stored.item!, ".env"), "utf8"), "SECRET=1\n");
  assert.deepEqual(stored.companions.map((c) => c.origin), [admin]);
  assert.ok(fs.existsSync(path.join(stored.companions[0].stored, "index")));
});

test("消す途中で Git が断ったら（ブランチを消せない）、フォルダと git の管理フォルダを元へ戻し、ゴミ箱にも残さない", async () => {
  const ctx = setup({ features: ["worktrees"] });
  const { dir: repo } = gitRepo({ dir: ctx.project.repo_path, files: { "a.txt": "a\n" } });
  const { wt, admin } = await worktreeOf(ctx, "feat/lock");
  gitIn(wt.root)("commit", "-q", "--allow-empty", "-m", "ここだけ");
  // ブランチの参照の鍵を先に取っておくと、git branch -D が断る
  const lock = path.join(repo, ".git", "refs", "heads", "feat", "lock.lock");
  fs.writeFileSync(lock, "");
  const res = await remove(ctx, wt.path, { delete_branch: true });
  assert.ok(res.status >= 400, `断るはず: ${res.status}`);
  assert.ok(fs.existsSync(path.join(wt.root, "a.txt")));
  assert.ok(fs.existsSync(admin));
  assert.match(worktreeList(repo), /feat\/lock/);
  assert.equal(gitIn(wt.root)("status", "--porcelain").trim(), "");
  assert.deepEqual(await trashList(ctx), []);
  assert.equal(gitIn(repo)("for-each-ref", "refs/kickoff/").trim(), "", "ブランチの先の控えも取り消す");
  fs.rmSync(lock);
});

test("フォルダのないワークツリーを消すと、その 1 件の記録だけを外す。ほかのフォルダのない記録と、同じ場所にできた別のフォルダには触らない", async () => {
  const ctx = setup({ features: ["worktrees"] });
  const { dir: repo } = gitRepo({ dir: ctx.project.repo_path, files: { "a.txt": "a\n" } });
  const { wt: gone } = await worktreeOf(ctx, "feat/gone");
  const { wt: other } = await worktreeOf(ctx, "feat/other");
  for (const w of [gone, other]) fs.rmSync(w.root, { recursive: true });
  const mine = gitRepo({ dir: gone.root, files: { "mine.txt": "別の作業\n" } });
  fs.writeFileSync(path.join(gone.root, "mine.txt"), "書きかけ\n");
  assert.equal((await remove(ctx, gone.path, { delete_branch: true })).status, 200, "別のフォルダの変更は、失うものに数えない");
  assert.doesNotMatch(worktreeList(repo), /feat\/gone/);
  assert.match(worktreeList(repo), /feat\/other/);
  assert.equal(gitIn(repo)("branch", "--list", "feat/gone").trim(), "");
  assert.match(mine.git("status", "--porcelain"), /M mine\.txt/);
});

test("コミットしていない変更は force なしでは消さない・ロックしたワークツリーは消さない（何も移さない）", async () => {
  const ctx = setup({ features: ["worktrees"] });
  const { dir: repo } = gitRepo({ dir: ctx.project.repo_path, files: { "a.txt": "a\n" } });
  const { wt } = await worktreeOf(ctx, "feat/keep");
  fs.writeFileSync(path.join(wt.root, "new.txt"), "n\n");
  assert.equal((await remove(ctx, wt.path)).status, 400);
  assert.ok(fs.existsSync(path.join(wt.root, "new.txt")));
  fs.rmSync(path.join(wt.root, "new.txt"));
  gitIn(repo)("worktree", "lock", wt.root);
  assert.equal((await remove(ctx, wt.path, { force: true })).status, 400);
  assert.ok(fs.existsSync(wt.root));
  assert.deepEqual(await trashList(ctx), []);
});

const restore = (ctx: Ctx, id: string) => ctx.api("POST /api/trash/:itemId/restore", { params: { itemId: id }, body: {} });

test("ゴミ箱から戻すと、フォルダと git の管理フォルダが元の場所へ戻り、ステージ・コミットしていない変更・無視しているファイルまで消す前と同じになる", async () => {
  const ctx = setup({ features: ["worktrees"] });
  const { dir: repo } = gitRepo({ dir: ctx.project.repo_path, files: { "a.txt": "a\n", "b.txt": "b\n", ".gitignore": ".env\n" } });
  const { wt, admin } = await worktreeOf(ctx, "feat/back");
  const inWt = gitIn(wt.root);
  inWt("commit", "-q", "--allow-empty", "-m", "ここだけ");
  fs.writeFileSync(path.join(wt.root, "a.txt"), "ステージ\n");
  inWt("add", "a.txt");
  fs.writeFileSync(path.join(wt.root, "a.txt"), "さらに書きかけ\n");
  fs.writeFileSync(path.join(wt.root, "new.txt"), "n\n");
  fs.writeFileSync(path.join(wt.root, ".env"), "SECRET=1\n");
  const before = inWt("status", "--porcelain");
  assert.equal((await remove(ctx, wt.path, { force: true, delete_branch: true })).status, 200);
  const [item] = await trashList(ctx);
  const res = await restore(ctx, item.id);
  assert.deepEqual(res, { status: 200, body: { path: wt.root, renamed: false, note: null } });
  assert.ok(fs.existsSync(admin));
  assert.match(worktreeList(repo), /branch refs\/heads\/feat\/back/);
  assert.equal(inWt("status", "--porcelain"), before);
  assert.equal(fs.readFileSync(path.join(wt.root, ".env"), "utf8"), "SECRET=1\n");
  assert.equal(inWt("log", "-1", "--format=%s").trim(), "ここだけ", "消したブランチは控えから作り直す");
  assert.deepEqual(await trashList(ctx), []);
  assert.equal(gitIn(repo)("for-each-ref", "refs/kickoff/").trim(), "");
  assert.equal(fs.existsSync(path.join(ctx.trashBin.dirOf("worktree"), item.id)), false);
});

test("戻す先が埋まっている（元の場所・同じブランチを取り出している）と、何も変えずに 409 で断る", async () => {
  const ctx = setup({ features: ["worktrees"] });
  const { dir: repo } = gitRepo({ dir: ctx.project.repo_path, files: { "a.txt": "a\n" } });
  const { wt } = await worktreeOf(ctx, "feat/full");
  assert.equal((await remove(ctx, wt.path)).status, 200);
  const [item] = await trashList(ctx);
  const stored = await ctx.trashBin.storedOf(ctx.trashBin.items.get(item.id)!);
  fs.mkdirSync(wt.root);
  const blocked = await restore(ctx, item.id);
  assert.equal(blocked.status, 409);
  assert.match(errorOf(blocked), /元の場所に別のフォルダがあります/);
  fs.rmSync(wt.root, { recursive: true });
  gitIn(repo)("switch", "-q", "feat/full");
  const taken = await restore(ctx, item.id);
  assert.equal(taken.status, 409);
  assert.match(errorOf(taken), /ブランチ feat\/full を別の作業場所/);
  assert.ok(fs.existsSync(stored.item!) && fs.existsSync(stored.companions[0].stored), "ゴミ箱の中身はそのまま");
  assert.equal((await trashList(ctx)).length, 1);
  gitIn(repo)("switch", "-q", "main");
  assert.equal((await restore(ctx, item.id)).status, 200);
  assert.match(worktreeList(repo), /feat\/full/);
});

test("消したブランチと同じ名前のブランチが別のコミットにあれば、何も変えずに 409 で断り、控えを残す。同じコミットなら戻す", async () => {
  const ctx = setup({ features: ["worktrees"] });
  const { dir: repo, git } = gitRepo({ dir: ctx.project.repo_path, files: { "a.txt": "a\n" } });
  const { wt } = await worktreeOf(ctx, "feat/again");
  gitIn(wt.root)("commit", "-q", "--allow-empty", "-m", "ここだけ");
  const lost = gitIn(wt.root)("rev-parse", "HEAD").trim();
  assert.equal((await remove(ctx, wt.path, { delete_branch: true })).status, 200);
  const [item] = await trashList(ctx);
  git("branch", "feat/again", "main");
  const taken = await restore(ctx, item.id);
  assert.equal(taken.status, 409);
  assert.match(errorOf(taken), /ブランチ「feat\/again」が、別のコミットにあります/);
  assert.equal(fs.existsSync(wt.root), false);
  assert.equal(git("rev-parse", `refs/kickoff/trash/${item.id}/branch`).trim(), lost, "控えを残す");
  assert.equal(git("rev-parse", "feat/again").trim(), git("rev-parse", "main").trim(), "いまあるブランチは動かさない");
  assert.equal((await trashList(ctx)).length, 1);

  git("branch", "-f", "feat/again", lost);
  assert.equal((await restore(ctx, item.id)).status, 200);
  assert.equal(gitIn(wt.root)("rev-parse", "HEAD").trim(), lost);
  assert.match(worktreeList(repo), /branch refs\/heads\/feat\/again/);
});

test("外付けのディスクの隠しフォルダにまだある件（覚え書きの place）は、そこから名前を変えて戻す", async () => {
  const ctx = setup({ features: ["worktrees"] });
  const { dir: repo } = gitRepo({ dir: ctx.project.repo_path, files: { "a.txt": "a\n" } });
  const { wt } = await worktreeOf(ctx, "feat/ext");
  fs.writeFileSync(path.join(wt.root, "b.txt"), "b\n");
  assert.equal((await remove(ctx, wt.path, { force: true })).status, 200);
  const [listed] = await trashList(ctx);
  // すぐ済ませる手順で隣の隠しフォルダへ移したのと同じ形にする（違うディスクはテストで作れないので、置き場ごと移して覚え書きを書き換える）
  const item = ctx.trashBin.items.get(listed.id)!;
  const hidden = path.join(path.dirname(wt.root), ".kickoff-trash");
  fs.mkdirSync(hidden, { recursive: true });
  fs.renameSync(path.join(ctx.trashBin.dirOf("worktree"), item.id), path.join(hidden, item.id));
  ctx.trashBin.items.setDetails(item.id, { ...item.details, place: hidden });
  assert.equal((await restore(ctx, item.id)).status, 200);
  assert.equal(fs.readFileSync(path.join(wt.root, "b.txt"), "utf8"), "b\n");
  assert.match(worktreeList(repo), /feat\/ext/);
  assert.equal(fs.existsSync(path.join(hidden, item.id)), false);
});

test("前の形の件（フォルダを持たない）: 途中の変更の控えがあればワークツリーを作り直し、なければブランチだけを戻す", async () => {
  const ctx = setup({ features: ["worktrees"] });
  const { dir: repo, git } = gitRepo({ dir: ctx.project.repo_path, files: { "a.txt": "a\n" } });
  const head = git("commit-tree", "main^{tree}", "-p", "main", "-m", "消したブランチのコミット").trim();
  const record = (branch: string, has_changes_ref: boolean) =>
    ctx.trashBin.addRecord({ project_id: ctx.project.id, kind: "worktree", label: `ワークツリー ${branch}`, by_chat_id: null, details: { branch, head, has_branch_ref: false, has_changes_ref } });

  const plain = await restore(ctx, record("feat/plain", false).id);
  assert.deepEqual(plain, { status: 200, body: { path: null, renamed: false, note: "ブランチ「feat/plain」を作りました" } });
  assert.equal(git("rev-parse", "feat/plain").trim(), head);
  assert.doesNotMatch(worktreeList(repo), /feat\/plain/);

  const changed = record("feat/changed", true);
  const blob = execFileSync("git", ["hash-object", "-w", "--stdin"], { cwd: repo, input: "書きかけ\n" }).toString().trim();
  const tree = execFileSync("git", ["mktree"], { cwd: repo, input: `100644 blob ${blob}\ta.txt\n` }).toString().trim();
  git("update-ref", trashRef(changed.id, "changes"), git("commit-tree", tree, "-p", head, "-m", "途中の変更").trim());
  assert.deepEqual(await restore(ctx, changed.id), { status: 200, body: { path: null, renamed: false, note: null } });
  const list = (await ctx.api("GET /api/projects/:projectId/git/worktrees", { params: { projectId: ctx.project.id } })).body;
  const made = list.find((w) => w.branch === "feat/changed")!;
  assert.equal(made.head, head);
  assert.equal(fs.readFileSync(path.join(made.root, "a.txt"), "utf8"), "書きかけ\n");
});

test("ワークツリーだけを消した件は、残したブランチが進んだあとでも、進んだ先とコミットしていない変更で戻る", async () => {
  const ctx = setup({ features: ["worktrees"] });
  const { dir: repo, git } = gitRepo({ dir: ctx.project.repo_path, files: { "a.txt": "a\n" } });
  const { wt } = await worktreeOf(ctx, "feat/on");
  fs.writeFileSync(path.join(wt.root, "a.txt"), "書きかけ\n");
  assert.equal((await remove(ctx, wt.path, { force: true })).status, 200);
  const next = git("commit-tree", "feat/on^{tree}", "-p", "feat/on", "-m", "残したブランチの続き").trim();
  git("branch", "-f", "feat/on", next);
  const [item] = await trashList(ctx);
  assert.equal((await restore(ctx, item.id)).status, 200);
  assert.equal(gitIn(wt.root)("rev-parse", "HEAD").trim(), next, "ブランチは動かさない");
  assert.equal(fs.readFileSync(path.join(wt.root, "a.txt"), "utf8"), "書きかけ\n");
  assert.match(worktreeList(repo), /branch refs\/heads\/feat\/on/);
});

test("コミットのないブランチのワークツリーも、フォルダごと元どおりに戻る", async () => {
  const ctx = setup({ features: ["worktrees"] });
  const { dir: repo, git } = gitRepo({ dir: ctx.project.repo_path, files: { "a.txt": "a\n" } });
  git("worktree", "add", "-q", "--orphan", "-b", "fresh", `${repo}-orphan`);
  const root = fs.realpathSync(`${repo}-orphan`);
  fs.writeFileSync(path.join(root, "new.txt"), "書きかけ\n");
  assert.equal((await remove(ctx, root, { force: true, delete_branch: true })).status, 200);
  assert.equal(fs.existsSync(root), false);
  const [item] = await trashList(ctx);
  const res = await restore(ctx, item.id);
  assert.equal(res.status, 200, errorOf(res));
  assert.equal(fs.readFileSync(path.join(root, "new.txt"), "utf8"), "書きかけ\n");
  assert.equal(gitIn(root)("symbolic-ref", "HEAD").trim(), "refs/heads/fresh");
});

test("ブランチから外れた、フォルダのない記録を片付ける間に、ほかから記録が消えても、控えを残す", async () => {
  const ctx = setup({ features: ["worktrees"] });
  const { git } = gitRepo({ dir: ctx.project.repo_path, files: { "a.txt": "a\n" } });
  const { wt } = await worktreeOf(ctx, "feat/off");
  gitIn(wt.root)("switch", "-q", "--detach");
  gitIn(wt.root)("commit", "-q", "--allow-empty", "-m", "ここだけ");
  const lost = gitIn(wt.root)("rev-parse", "HEAD").trim();
  fs.rmSync(wt.root, { recursive: true });
  const add = ctx.trashBin.addRecord.bind(ctx.trashBin);
  ctx.trashBin.addRecord = (item) => {
    git("worktree", "prune", "--expire=now");
    return add(item);
  };
  const res = await remove(ctx, wt.path);
  assert.equal(res.status, 200, JSON.stringify(res.body));
  const [item] = await trashList(ctx);
  assert.equal(git("rev-parse", trashRef(item.id, "branch")).trim(), lost);
});
