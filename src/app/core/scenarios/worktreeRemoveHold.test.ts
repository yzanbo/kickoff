// 機能をまたぐ筋書き: ワークツリーを消している間の印（worktrees が chat の片付け中の印を付ける）× チャットの作業・AI の予約 × 外れたコミットの控え（trash）
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import { setup, until } from "@/app/core/testing/testServer";
import { chatOf, isBusy, noticesOf, sendAndWait } from "@/features/chat/core/testing";
import { failingGit } from "@/foundation/core/testing/failingGit";
import { gitIn, gitRepo } from "@/foundation/core/testing/gitRepo";

type Ctx = ReturnType<typeof setup>;

/** Git のプロジェクトと、新しいワークツリーで動かして終わったチャット */
async function worktreeChat(ctx: Ctx, branch: string) {
  gitRepo({ dir: ctx.project.repo_path, files: { "a.txt": "a\n" } });
  const chatId = await sendAndWait(ctx, { projectId: ctx.project.id, text: "並行で", body: { new_worktree_branch: branch } });
  return { chatId, wt: (await chatOf(ctx, chatId)).worktree_path! };
}

const remove = (ctx: Ctx, wt: string, deleteBranch: boolean) => ctx.api("POST /api/projects/:projectId/git/worktrees/remove", { params: { projectId: ctx.project.id }, body: { path: wt, delete_branch: deleteBranch } });
const refs = (repo: string) => execFileSync("git", ["for-each-ref", "--format=%(refname)", "refs/kickoff/"], { cwd: repo }).toString().trim();

test("消している間は、そのワークツリーを使い始められず、使っていたチャットにも送れない。済んだら本体で続けられる", async () => {
  const ctx = setup();
  const { api, runner } = ctx;
  const { chatId, wt } = await worktreeChat(ctx, "feat/hold");
  let finished = false;
  const removing = remove(ctx, wt, true).finally(() => (finished = true));
  // 印は、消す側が一覧を読み終えてから、チャットを本体へ戻し終えるまで付く
  await until(() => runner.occupiedBy(chatId) === "held");
  await assert.rejects(runner.enterWorkplace(wt, async () => {}), /片付け中です/);
  await assert.rejects(runner.message(chatId, { text: "続き" }), /片付け中です/);
  assert.equal(finished, false);
  assert.equal((await removing).status, 200);
  assert.equal(runner.occupiedBy(chatId), null);
  assert.ok((await api("POST /api/chats/:chatId/messages", { params: { chatId }, body: { text: "本体で続き" } })).status < 300);
  await until(async () => !(await isBusy(ctx, chatId)));
  assert.equal((await chatOf(ctx, chatId)).worktree_path, null);
});

test("消している途中で終了に入ったら、チャットを本体へ戻し終えるまで待つ", async () => {
  const ctx = setup();
  const { chatId, wt } = await worktreeChat(ctx, "feat/closing");
  const removing = remove(ctx, wt, true);
  await until(() => ctx.runner.occupiedBy(chatId) === "held");
  // メインは、この数を見て終了の上限を延ばす
  assert.equal(ctx.assembled.lingeringWork(), 1);
  // 終わるときに待つ裏の仕事（serve.ts の close と同じ呼び方）
  await Promise.all(ctx.assembled.features.map((f) => f.lingering?.settle()));
  assert.deepEqual([fs.existsSync(wt), (await chatOf(ctx, chatId)).worktree_path], [false, null]);
  assert.equal((await removing).status, 200);
});

test("ブランチから外れたワークツリーを消すと、どのブランチにもないコミットを控えに入れる（ブランチにあるものだけなら入れない）", async () => {
  const ctx = setup();
  const { api, project, store } = ctx;
  const repo = project.repo_path;
  const { wt } = await worktreeChat(ctx, "feat/detached");
  gitIn(wt)("checkout", "-q", "--detach");
  gitIn(wt)("commit", "-q", "--allow-empty", "-m", "どのブランチにもない");
  const lost = gitIn(wt)("rev-parse", "HEAD").trim();
  assert.equal((await remove(ctx, wt, false)).status, 200);
  const [item] = store.trash.list(project.id);
  assert.match(item.label, /取り込んでいないコミット 1 個/);
  assert.equal(gitIn(repo)("rev-parse", refs(repo)).trim(), lost);
  // 戻すと、外れたままの同じコミットに戻り、控えは消える
  assert.equal((await api("POST /api/trash/:itemId/restore", { params: { itemId: item.id }, body: {} })).status, 200);
  assert.equal(gitIn(wt)("rev-parse", "HEAD").trim(), lost);
  assert.equal(refs(repo), "");
  gitIn(wt)("checkout", "-q", "--detach", "feat/detached");
  assert.equal((await remove(ctx, wt, false)).status, 200);
  assert.equal(refs(repo), "");
});

test("変更があるか調べられないワークツリーは、調べられなかったと返し、force なしでは消さない。force なら、数は分からないまま控えに入れて消す", async () => {
  const ctx = setup();
  const { api, project, store } = ctx;
  const { wt } = await worktreeChat(ctx, "feat/broken");
  fs.writeFileSync(path.join(wt, "new.txt"), "失うもの\n");
  // 索引を壊すと、一覧には出るが git status が失敗する
  const index = gitIn(wt)("rev-parse", "--path-format=absolute", "--git-path", "index").trim();
  fs.writeFileSync(index, "壊れた索引");
  const params = { projectId: project.id };
  const info = (await api("GET /api/projects/:projectId/git/worktrees/info", { params, query: { path: wt } })).body;
  assert.deepEqual([info.changes, info.changes_unknown, info.commits_unknown], [0, true, false]);
  const refused = await remove(ctx, wt, false);
  assert.deepEqual([refused.status, JSON.stringify(refused.body).includes("調べられませんでした"), fs.existsSync(wt)], [400, true, true]);
  assert.equal((await api("POST /api/projects/:projectId/git/worktrees/remove", { params, body: { path: wt, force: true } })).status, 200);
  assert.match(store.trash.list(project.id)[0].label, /変更（数は分かりません）/);
  assert.equal(fs.existsSync(wt), false);
});

test("ブランチから外れたワークツリーのコミットを数えられなければ、失うものとして控えに入れる", async () => {
  const ctx = setup();
  const { project, store } = ctx;
  const repo = project.repo_path;
  const { wt } = await worktreeChat(ctx, "feat/uncounted");
  gitIn(wt)("checkout", "-q", "--detach");
  gitIn(wt)("commit", "-q", "--allow-empty", "-m", "どのブランチにもない");
  const lost = gitIn(wt)("rev-parse", "HEAD").trim();
  // ないコミットを指すタグがあると、数える git rev-list だけが失敗する
  fs.writeFileSync(path.join(repo, ".git/refs/tags/broken"), `${"1".repeat(40)}\n`);
  assert.equal((await remove(ctx, wt, false)).status, 200);
  assert.equal(store.trash.list(project.id).length, 1);
  assert.equal(gitIn(repo)("rev-parse", refs(repo)).trim(), lost);
});

test("消すのに途中で失敗したら、印も消している途中の扱いも外れる。直せば、もう一度消せる", async () => {
  const ctx = setup();
  const { chatId, wt } = await worktreeChat(ctx, "feat/stuck");
  // Git の管理フォルダを書き込めなくすると、ゴミ箱へ移せない
  const git = gitIn(wt)("rev-parse", "--absolute-git-dir").trim();
  fs.chmodSync(git, 0o500);
  const failed = await remove(ctx, wt, true).finally(() => fs.chmodSync(git, 0o700));
  assert.ok(failed.status >= 400, JSON.stringify(failed.body));
  assert.deepEqual([fs.existsSync(wt), ctx.runner.occupiedBy(chatId), (await chatOf(ctx, chatId)).worktree_path], [true, null, wt]);
  await ctx.runner.enterWorkplace(wt, async () => {});
  assert.equal((await remove(ctx, wt, true)).status, 200);
  assert.equal(fs.existsSync(wt), false);
});

test("消す前の確かめは、ブランチから外れたワークツリーの、どのブランチにもないコミットを数える", async () => {
  const ctx = setup();
  const { wt } = await worktreeChat(ctx, "feat/loose");
  gitIn(wt)("checkout", "-q", "--detach");
  gitIn(wt)("commit", "-q", "--allow-empty", "-m", "どのブランチにもない");
  const info = (await ctx.api("GET /api/projects/:projectId/git/worktrees/info", { params: { projectId: ctx.project.id }, query: { path: wt } })).body;
  assert.deepEqual([info.branch, info.only_here, info.detached_commits, info.commits_unknown], [null, 0, 1, false]);
});

test("予約した後始末: ほかの片付けの途中なら待ち、もう片付いていたら、できなかったとは書かずにそう知らせる", async () => {
  const ctx = setup();
  const { api, project, runner, provider, worktreeFinisher } = ctx;
  const { chatId, wt } = await worktreeChat(ctx, "feat/twice");
  const other = await sendAndWait(ctx, { projectId: project.id, text: "同じ場所で", body: { worktree_path: wt } });
  const release = provider.hold();
  await api("POST /api/chats/:chatId/messages", { params: { chatId }, body: { text: "片付けて" } });
  await until(() => isBusy(ctx, chatId));
  await worktreeFinisher.finishFromChat(chatId, undefined);
  // 別の片付けが、同じワークツリーを使うほかのチャットに印を付けている
  const hold = runner.holdWorkplace({ roots: [], chatIds: [other] });
  release();
  await until(async () => !(await isBusy(ctx, chatId)));
  assert.ok(runner.hasTurnEnd(chatId, "finish_worktree"));
  assert.ok(fs.existsSync(wt));
  gitIn(project.repo_path)("worktree", "remove", "--force", wt);
  hold.release();
  await until(() => !runner.hasTurnEnd(chatId, "finish_worktree"));
  assert.match((await noticesOf(ctx, chatId)).at(-1) ?? "", /もう片付いています/);
  assert.equal(runner.hasTurnEnd(chatId, "finish_worktree"), false);
});

test.each([{ folder: "ある" }, { folder: "ない" }])("ブランチの先を読めなければ、ブランチも消す片付けは断り、何も変えない（フォルダが$folder）", async ({ folder }) => {
  const ctx = setup();
  const { chatId, wt } = await worktreeChat(ctx, "feat/unread");
  const repo = gitIn(ctx.project.repo_path);
  if (folder === "ない") fs.rmSync(wt, { recursive: true });
  const other = await sendAndWait(ctx, { projectId: ctx.project.id, text: "本体で" });
  const repair = failingGit("rev-parse*refs/heads/feat/unread*", "for-each-ref*refs/heads/feat/unread*");
  await assert.rejects(ctx.worktreeFinisher.finishFromChat(other, "feat/unread"), /ブランチ「feat\/unread」を読めないので、片付けられません/);
  repair();
  assert.deepEqual([refs(ctx.project.repo_path), (await chatOf(ctx, chatId)).worktree_path], ["", wt]);
  assert.match(repo("worktree", "list", "--porcelain"), /branch refs\/heads\/feat\/unread/);
  await ctx.worktreeFinisher.finishFromChat(other, "feat/unread");
  assert.equal(repo("branch", "--list", "feat/unread").trim(), "");
});
