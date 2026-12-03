// ワークツリーを消すと、すぐの段で返して後片付けを裏で続ける: 知らせ（始まり・進み具合・済んだ・失敗）・重ねた頼みは 409・
// 外付けから Mac 内のゴミ箱へ写す
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { onTestFinished, test } from "vitest";
import type { BusEvent } from "@shared/foundation/contract";
import type { WorktreeTrashDetails } from "@shared/trash/types";
import type { WorktreeCleanupEvent } from "@shared/worktrees/cleanup";
import { setup, until } from "@/app/core/testing/testServer";
import { bareRemote, gitIn, gitRepo } from "@/foundation/core/testing/gitRepo";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { cleanupSteps } from "./cleanupSteps";

type Ctx = ReturnType<typeof setup>;

async function worktreeOf(ctx: Ctx, branch: string) {
  const list = (await ctx.api("POST /api/projects/:projectId/git/worktrees", { params: { projectId: ctx.project.id }, body: { branch } })).body;
  return list.find((w) => w.branch === branch)!;
}

const remove = (ctx: Ctx, folder: string, body: { force?: boolean; delete_branch?: boolean; pull_main?: boolean; window_id?: string | null } = {}) =>
  ctx.api("POST /api/projects/:projectId/git/worktrees/remove", { params: { projectId: ctx.project.id }, body: { path: folder, ...body } });

/** 後片付けの知らせを集める */
function cleanupEvents(ctx: Ctx): WorktreeCleanupEvent[] {
  const seen: WorktreeCleanupEvent[] = [];
  const off = ctx.bus.subscribe((e: BusEvent) => {
    if (e.type === "worktree_cleanup") seen.push(e);
  });
  onTestFinished(off);
  return seen;
}

/** 待たせておける段（終わらせるまで続く） */
function heldStep(step: "pull" | "trash_copy") {
  let finish = () => {};
  const done = new Promise<void>((resolve) => (finish = resolve));
  onTestFinished(() => finish());
  return { step, run: () => done, finish: () => finish() };
}

test("本体を最新にする片付けは、すぐの段で返し（後片付けの ID）、裏で pull して始まり・進み具合・済んだを頼んだ窓の ID つきで知らせる", async () => {
  const ctx = setup({ features: ["worktrees"] });
  const { dir: repo } = gitRepo({ dir: ctx.project.repo_path, files: { "a.txt": "a\n" } });
  const remote = bareRemote(repo);
  gitIn(repo)("remote", "add", "origin", remote);
  gitIn(repo)("fetch", "-q", "origin");
  gitIn(repo)("branch", "-q", "--set-upstream-to=origin/main");
  // リモートだけに進んだコミットを置く（pull で本体に入る）
  const other = path.join(tempDir(), "other");
  gitIn(path.dirname(other))("clone", "-q", remote, other);
  fs.writeFileSync(path.join(other, "b.txt"), "b\n");
  gitIn(other)("add", "b.txt");
  gitIn(other)("commit", "-q", "-m", "b");
  gitIn(other)("push", "-q", "origin", "main");
  const wt = await worktreeOf(ctx, "feat/pull");
  const seen = cleanupEvents(ctx);
  const res = await remove(ctx, wt.path, { delete_branch: true, pull_main: true, window_id: "win-1" });
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.worktrees.map((w) => w.main), [true]);
  const id = res.body.cleanup_id;
  assert.ok(id);
  await until(() => seen.some((e) => e.state === "done"));
  assert.deepEqual(seen.map((e) => e.state), ["started", "progress", "done"]);
  assert.deepEqual(seen.map((e) => [e.id, e.window_id, e.path, e.branch, e.steps]), Array(3).fill([id, "win-1", wt.path, "feat/pull", ["pull"]]));
  assert.equal(fs.readFileSync(path.join(repo, "b.txt"), "utf8"), "b\n");
  assert.equal(ctx.worktreeCleanups.busy(wt.path), false);
});

test("後片付けができなければ（本体を最新にできない）、消すのは済ませたまま、できなかった段と理由を知らせる", async () => {
  const ctx = setup({ features: ["worktrees"] });
  gitRepo({ dir: ctx.project.repo_path, files: { "a.txt": "a\n" } });
  const wt = await worktreeOf(ctx, "feat/nopull");
  const seen = cleanupEvents(ctx);
  const res = await remove(ctx, wt.path, { pull_main: true });
  assert.equal(res.status, 200);
  assert.equal(fs.existsSync(wt.root), false);
  await until(() => seen.some((e) => e.state === "failed"));
  const failed = seen.find((e) => e.state === "failed");
  assert.ok(failed?.state === "failed");
  assert.equal(failed.window_id, null);
  assert.deepEqual(failed.errors.map((e) => e.step), ["pull"]);
  assert.ok(failed.errors[0].message.length > 0);
});

test("消している途中・後片付けの途中のワークツリーを重ねて消す頼みは 409 で断り、後片付けが済めば一覧からも外れる", async () => {
  const ctx = setup({ features: ["worktrees"] });
  gitRepo({ dir: ctx.project.repo_path, files: { "a.txt": "a\n" } });
  const wt = await worktreeOf(ctx, "feat/twice");
  const held = heldStep("pull");
  ctx.worktreeCleanups.start({ projectId: ctx.project.id, path: wt.path, branch: "feat/twice", windowId: null, byChatId: null, trashId: null, steps: [held] });
  const res = await remove(ctx, wt.path);
  assert.equal(res.status, 409);
  assert.ok(fs.existsSync(wt.root), "断ったら何も変えない");
  held.finish();
  await until(() => ctx.worktreeCleanups.count() === 0);
  assert.equal((await remove(ctx, wt.path)).status, 200);
});

test("外付けの隠しフォルダにある件は、後片付けで Mac 内のゴミ箱へ写し（進み具合を知らせ）、写し終えたら隠しフォルダを消す。写している途中は戻すのを断る", async () => {
  const ctx = setup({ features: ["worktrees"] });
  const { dir: repo } = gitRepo({ dir: ctx.project.repo_path, files: { "a.txt": "a\n" } });
  const wt = await worktreeOf(ctx, "feat/ext");
  fs.writeFileSync(path.join(wt.root, "b.txt"), "b\n");
  assert.equal((await remove(ctx, wt.path, { force: true })).status, 200);
  const [listed] = (await ctx.api("GET /api/projects/:projectId/trash", { params: { projectId: ctx.project.id } })).body;
  // すぐの段で隣の隠しフォルダへ移したのと同じ形にする（違うディスクはテストで作れないので、置き場ごと移して覚え書きを書き換える）
  const item = ctx.trashBin.items.get(listed.id)!;
  const hidden = path.join(path.dirname(wt.root), ".kickoff-trash");
  const stored = path.join(ctx.trashBin.dirOf("worktree"), item.id);
  fs.mkdirSync(hidden, { recursive: true });
  fs.renameSync(stored, path.join(hidden, item.id));
  ctx.trashBin.items.setDetails(item.id, { ...item.details, place: hidden });
  // 写している途中は戻さない（写しかけが残る）
  const held = heldStep("trash_copy");
  ctx.worktreeCleanups.start({ projectId: ctx.project.id, path: wt.root, branch: "feat/ext", windowId: null, byChatId: null, trashId: item.id, steps: [held] });
  const blocked = await ctx.api("POST /api/trash/:itemId/restore", { params: { itemId: item.id }, body: {} });
  assert.equal(blocked.status, 409);
  held.finish();
  await until(() => ctx.worktreeCleanups.count() === 0);
  // 後片付けで写す
  const seen = cleanupEvents(ctx);
  const deps = { trashBin: ctx.trashBin, envs: ctx.worktreeEnvs, workplace: ctx.k.workplace, pull: async () => {} };
  const steps = cleanupSteps(deps, { repo, composeNames: [], remote: null, pullDir: null, copyTrashId: item.id });
  ctx.worktreeCleanups.start({ projectId: ctx.project.id, path: wt.root, branch: "feat/ext", windowId: null, byChatId: null, trashId: item.id, steps });
  await until(() => seen.some((e) => e.state === "done"));
  const ratios = seen.flatMap((e) => (e.state === "progress" && e.progress !== null ? [e.progress] : []));
  assert.deepEqual([ratios[0], ratios.at(-1)], [0, 1]);
  assert.equal((ctx.trashBin.items.get(item.id)?.details as WorktreeTrashDetails).place, null);
  assert.equal(fs.readFileSync(path.join(stored, "item", path.basename(wt.root), "b.txt"), "utf8"), "b\n");
  assert.equal(fs.existsSync(hidden), false, "空になった隠しフォルダも消す");
  // 写したあとはゴミ箱から戻せる（同じディスクなので名前の変更。外付けへ写し直すときだけ worktree_restore_progress を知らせる）
  const restored: BusEvent[] = [];
  onTestFinished(ctx.bus.subscribe((e) => void (e.type === "worktree_restore_progress" && restored.push(e))));
  assert.equal((await ctx.api("POST /api/trash/:itemId/restore", { params: { itemId: item.id }, body: {} })).status, 200);
  assert.equal(fs.readFileSync(path.join(wt.root, "b.txt"), "utf8"), "b\n");
  assert.match(gitIn(repo)("worktree", "list", "--porcelain"), /feat\/ext/);
  assert.deepEqual(restored, []);
});
