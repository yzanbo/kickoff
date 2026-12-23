// ワークツリーを消すと、すぐ済ませる手順で返して後片付けを裏で続ける: 知らせ（始まり・進み具合・済んだ・失敗）・重ねた頼みは 409・
// 外付けから Mac 内のゴミ箱へ写す・終わるときに上限まで待ち、打ち切ったら次の起動で知らせが取れる
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { onTestFinished, test } from "vitest";
import type { BusEvent } from "@shared/foundation/contract";
import type { WorktreeTrashDetails } from "@shared/trash/types";
import type { WorktreeCleanupEvent } from "@shared/worktrees/cleanup";
import { setup, until } from "@/app/core/testing/testServer";
import { bareRemote, gitIn, gitRepo } from "@/foundation/core/testing/gitRepo";
import { manualClock } from "@/foundation/core/testing/manualClock";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { CleanupBusy, folderKey, remoteBranchKey } from "./cleanup";
import { resumeTrashCopies } from "./cleanupSteps";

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

/** 待たせておける手順（終わらせるまで続く） */
function heldStep(step: "pull" | "trash_copy") {
  let finish = () => {};
  const done = new Promise<void>((resolve) => (finish = resolve));
  onTestFinished(() => finish());
  return { step, run: () => done, finish: () => finish() };
}

test("本体を最新にする片付けは、すぐ済ませる手順で返し（後片付けの ID）、裏で pull して始まり・進み具合・済んだを頼んだウィンドウの ID つきで知らせる", async () => {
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
  assert.deepEqual((await ctx.api("GET /api/worktree-cleanups")).body, { running: [], leftovers: [] });
});

test("後片付けがなければ、応答の cleanup_id は null で、すぐ済ませる手順で済んだこと（removed）だけを頼んだウィンドウの ID つきで知らせる", async () => {
  const ctx = setup({ features: ["worktrees"] });
  gitRepo({ dir: ctx.project.repo_path, files: { "a.txt": "a\n" } });
  const wt = await worktreeOf(ctx, "feat/plain");
  const seen = cleanupEvents(ctx);
  const res = await remove(ctx, wt.path, { window_id: "win-1" });
  assert.equal(res.status, 200);
  assert.equal(res.body.cleanup_id, null);
  assert.deepEqual(seen.map((e) => [e.state, e.window_id, e.path, e.branch, e.steps]), [["removed", "win-1", wt.path, "feat/plain", []]]);
  assert.equal(ctx.worktreeCleanups.count(), 0);
});

test("後片付けができなければ（本体を最新にできない）、消すのは済ませたまま、できなかった手順と理由を知らせる", async () => {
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
  const id = ctx.worktreeCleanups.start({ projectId: ctx.project.id, path: wt.path, branch: "feat/twice", windowId: null, byChatId: null, trashId: null, keys: [folderKey(wt.path)], steps: [held] });
  const res = await remove(ctx, wt.path);
  assert.equal(res.status, 409);
  assert.ok(fs.existsSync(wt.root), "断ったら何も変えない");
  assert.deepEqual((await ctx.api("GET /api/worktree-cleanups")).body.running.map((j) => j.id), [id]);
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
  // すぐ済ませる手順で隣の隠しフォルダへ移したのと同じ形にする（違うディスクはテストで作れないので、置き場ごと移して覚え書きを書き換える）
  const item = ctx.trashBin.items.get(listed.id)!;
  const hidden = path.join(path.dirname(wt.root), ".kickoff-trash");
  const stored = path.join(ctx.trashBin.dirOf("worktree"), item.id);
  fs.mkdirSync(hidden, { recursive: true });
  fs.renameSync(stored, path.join(hidden, item.id));
  ctx.trashBin.items.setDetails(item.id, { ...item.details, place: hidden });
  // 写している途中は戻さない（写しかけが残る）
  const held = heldStep("trash_copy");
  ctx.worktreeCleanups.start({ projectId: ctx.project.id, path: wt.root, branch: "feat/ext", windowId: null, byChatId: null, trashId: item.id, keys: [folderKey(wt.root)], steps: [held] });
  const blocked = await ctx.api("POST /api/trash/:itemId/restore", { params: { itemId: item.id }, body: {} });
  assert.equal(blocked.status, 409);
  held.finish();
  await until(() => ctx.worktreeCleanups.count() === 0);
  // 起動したときの写しの続き
  const seen = cleanupEvents(ctx);
  resumeTrashCopies(ctx.trashBin, ctx.worktreeCleanups);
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

test("終わるときは後片付けを上限まで待ち、打ち切ったら済ませられなかった手順を残す。次の起動で取れ、知らせ終えたら消せる", async () => {
  const dbFile = path.join(tempDir(), "kickoff.db");
  const clock = manualClock();
  const first = setup({ features: ["worktrees"], dbFile, clock });
  // 待てば済むもの
  const quick = heldStep("pull");
  first.worktreeCleanups.start({ projectId: first.project.id, path: "/tmp/p-worktrees/quick", branch: "quick", windowId: null, byChatId: null, trashId: null, keys: [], steps: [quick] });
  const settled = first.worktreeCleanups.settle(25_000);
  quick.finish();
  assert.equal(await settled, true);
  // 上限を過ぎても終わらないもの（写す手順は次の起動で続きを写すので残さない）
  const slow = heldStep("pull");
  const id = first.worktreeCleanups.start({
    projectId: first.project.id,
    path: "/tmp/p-worktrees/slow",
    branch: "slow",
    windowId: "win-1",
    byChatId: null,
    trashId: null,
    keys: [],
    steps: [{ step: "docker", run: async () => {} }, slow, { step: "trash_copy", run: () => new Promise(() => {}) }],
  });
  const waiting = first.worktreeCleanups.settle(25_000);
  await until(() => clock.pending > 0);
  await clock.advance(25_000);
  assert.equal(await waiting, false);
  await first.close();
  const next = setup({ features: ["worktrees"], dbFile });
  const { leftovers } = (await next.api("GET /api/worktree-cleanups")).body;
  assert.ok(id);
  assert.deepEqual(leftovers.map((l) => [l.id, l.project_id, l.path, l.branch, l.steps]), [[id, first.project.id, "/tmp/p-worktrees/slow", "slow", ["pull"]]]);
  assert.equal((await next.api("DELETE /api/worktree-cleanups/leftovers/:leftoverId", { params: { leftoverId: id } })).status, 204);
  assert.deepEqual((await next.api("GET /api/worktree-cleanups")).body.leftovers, []);
  assert.equal((await next.api("DELETE /api/worktree-cleanups/leftovers/:leftoverId", { params: { leftoverId: id } })).status, 404);
});

test("待ちを打ち切ったあとで、すぐ済ませる手順が後片付けを始めたら、その手順も残す", async () => {
  const clock = manualClock();
  const ctx = setup({ features: ["worktrees"], clock });
  const release = ctx.worktreeCleanups.claim([folderKey("/tmp/p-worktrees/late")], { kind: "worktree", name: "late" });
  const waiting = ctx.worktreeCleanups.settle(25_000);
  await until(() => clock.pending > 0);
  await clock.advance(25_000);
  assert.equal(await waiting, false);
  const step = heldStep("pull");
  const id = ctx.worktreeCleanups.start({ projectId: ctx.project.id, path: "/tmp/p-worktrees/late", branch: "late", windowId: null, byChatId: null, trashId: null, keys: [], steps: [step] });
  release();
  const left = async () => (await ctx.api("GET /api/worktree-cleanups")).body.leftovers.map((l) => [l.id, l.steps]);
  assert.deepEqual(await left(), [[id, ["pull"]]]);
  // プロセスが終わるまでに済んだら、残さない
  step.finish();
  await until(() => ctx.worktreeCleanups.count() === 0);
  assert.deepEqual(await left(), []);
});

test("待つものがなくて待ちが済んだあとで始まった後片付けも、済むまでは残す", async () => {
  const ctx = setup({ features: ["worktrees"] });
  assert.equal(await ctx.worktreeCleanups.settle(25_000), true);
  const step = heldStep("pull");
  const id = ctx.worktreeCleanups.start({ projectId: ctx.project.id, path: null, branch: "late", windowId: null, byChatId: null, trashId: null, keys: [], steps: [step] });
  const left = async () => (await ctx.api("GET /api/worktree-cleanups")).body.leftovers.map((l) => [l.id, l.steps]);
  assert.deepEqual(await left(), [[id, ["pull"]]]);
  step.finish();
  await until(() => ctx.worktreeCleanups.count() === 0);
  assert.deepEqual(await left(), []);
});

test("消す頼みは、GitHub 側のブランチも消すときも、受けたその場で途中のものに数える（終了がその直後でも待てる）", async () => {
  const ctx = setup({ features: ["worktrees"] });
  gitRepo({ dir: ctx.project.repo_path, files: { "a.txt": "a\n" } });
  const wt = await worktreeOf(ctx, "feat/now");
  const tip = gitIn(wt.path)("rev-parse", "HEAD").trim();
  const hold = ctx.runner.holdWorkplace({ roots: [wt.path], chatIds: [] });
  const opts = { force: false, folder: "present", deleteBranch: false, downVolumes: false, dropDbConnections: false, closeTerminals: false, windowId: null } as const;
  const removed = ctx.worktreeRemoval.remove(ctx.project, wt, { ...opts, seen: { branch: "feat/now", tip }, hold, remote: { target: { remote: "origin", branch: "feat/now" }, seen_tip: tip } });
  assert.equal(ctx.worktreeCleanups.count(), 1);
  await removed.finally(() => hold.release());
  assert.equal(fs.existsSync(wt.path), false);
  await until(() => ctx.worktreeCleanups.count() === 0);
});

test("終わるのを待つ間に画面などから始まった後片付けも、済むまで待つ", async () => {
  const ctx = setup({ features: ["worktrees"], clock: manualClock() });
  const [first, second] = [heldStep("pull"), heldStep("pull")];
  const plan = { projectId: ctx.project.id, path: "/tmp/p-worktrees/a", branch: "a", windowId: null, byChatId: null, trashId: null, keys: [] };
  ctx.worktreeCleanups.start({ ...plan, steps: [first] });
  let finished = false;
  const settled = ctx.worktreeCleanups.settle(25_000).finally(() => (finished = true));
  ctx.worktreeCleanups.start({ ...plan, steps: [second] });
  first.finish();
  await until(() => ctx.worktreeCleanups.count() === 1);
  for (let i = 0; i < 20; i++) await new Promise((done) => setImmediate(done));
  assert.equal(finished, false);
  second.finish();
  assert.equal(await settled, true);
});

test("写し終えたのに覚え書きだけが「写す前」に戻っていても（DB を控えに戻したとき）、ただ 1 つ残った中身を消さない", async () => {
  const ctx = setup({ features: ["worktrees"] });
  gitRepo({ dir: ctx.project.repo_path, files: { "a.txt": "a\n" } });
  const wt = await worktreeOf(ctx, "feat/ext");
  fs.writeFileSync(path.join(wt.root, "b.txt"), "b\n");
  assert.equal((await remove(ctx, wt.path, { force: true })).status, 200);
  const [listed] = (await ctx.api("GET /api/projects/:projectId/trash", { params: { projectId: ctx.project.id } })).body;
  const item = ctx.trashBin.items.get(listed.id)!;
  ctx.trashBin.items.setDetails(item.id, { ...item.details, place: path.join(path.dirname(wt.root), ".kickoff-trash") });
  await until(() => ctx.worktreeCleanups.count() === 0);
  resumeTrashCopies(ctx.trashBin, ctx.worktreeCleanups);
  await until(() => (ctx.trashBin.items.get(item.id)?.details as WorktreeTrashDetails).place === null);
  // 覚え書きを外したあとも、隠しフォルダを片付け終えるまでは「移している途中」で戻せない
  await until(() => ctx.worktreeCleanups.count() === 0);
  assert.equal((await ctx.api("POST /api/trash/:itemId/restore", { params: { itemId: item.id }, body: {} })).status, 200);
  assert.equal(fs.readFileSync(path.join(wt.root, "b.txt"), "utf8"), "b\n");
});

test("GitHub 側のブランチだけの後片付け: 同じリポジトリの同じブランチだけを重ねた頼みとして断り、打ち切ったらフォルダなしで残す", async () => {
  const clock = manualClock();
  const ctx = setup({ features: ["worktrees"], clock });
  const key = (dir: string, branch: string) => remoteBranchKey(dir, { remote: "origin", branch });
  const seen = cleanupEvents(ctx);
  const plan = { projectId: ctx.project.id, path: null, branch: "feat/a", windowId: null, byChatId: null, trashId: null, keys: [key("/r/.git", "feat/a")] };
  ctx.worktreeCleanups.start({ ...plan, steps: [{ step: "remote", run: () => new Promise(() => {}) }] });
  assert.deepEqual([seen[0].path, seen[0].branch], [null, "feat/a"]);

  const claim = (...keys: string[]) => ctx.worktreeCleanups.claim(keys, { kind: "remote_branch", name: "feat/a" });
  assert.throws(() => claim(folderKey("/w/a"), key("/r/.git", "feat/a")), (e: unknown) => e instanceof CleanupBusy && /GitHub 側のブランチ「feat\/a」は、いま片付けている途中です/.test(e.message));
  // 断ったときは、一緒に頼んだものにも印を付けない
  assert.equal(ctx.worktreeCleanups.busy(folderKey("/w/a")), false);
  const release = claim(key("/r/.git", "feat/b"), key("/other/.git", "feat/a"));
  assert.ok(ctx.worktreeCleanups.busy(key("/other/.git", "feat/a")));
  release();
  assert.equal(ctx.worktreeCleanups.busy(key("/other/.git", "feat/a")), false);

  const waiting = ctx.worktreeCleanups.settle(25_000);
  await until(() => clock.pending > 0);
  await clock.advance(25_000);
  assert.equal(await waiting, false);
  const { leftovers } = (await ctx.api("GET /api/worktree-cleanups")).body;
  assert.deepEqual(leftovers.map((l) => [l.path, l.branch, l.steps]), [[null, "feat/a", ["remote"]]]);
});
