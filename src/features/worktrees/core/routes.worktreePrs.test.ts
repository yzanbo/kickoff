// API のテスト: ワークツリーの PR の知らせ（見張り・確認を閉じる・片付けたら消える。共通の準備は testing/testServer.ts）
import assert from "node:assert/strict";
import { test } from "vitest";
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import path from "node:path";
import type { ProjectGitHub, WorktreePrNotice } from "@shared/git/types";
import type { PrCleanupBody } from "@shared/worktrees/contract";
import type { BusEvent } from "@shared/foundation/contract";
import { errorOf, setup, until } from "@/app/core/testing/testServer";
import { breakTrashCopyOf } from "@/app/core/testing/unsavedTip";
import { gitIn, gitRepo as plainRepo, moveToMissingDisk } from "@/foundation/core/testing/gitRepo";
import { forgetWorktrees } from "@/foundation/core/workplace/worktrees";

const merged = (number: number, branch: string, state: "MERGED" | "CLOSED" | "OPEN" = "MERGED") => ({
  number,
  title: `PR ${number}`,
  url: `https://github.com/o/r/pull/${number}`,
  state,
  branch,
  head_owner: "o",
  is_cross: false,
  merge: null,
});

/** GitHub の o/r に置くリポジトリ（PR の持ち主は、プッシュ先から決まる） */
function gitRepo(opts: Parameters<typeof plainRepo>[0]) {
  const repo = plainRepo(opts);
  repo.git("remote", "add", "origin", "https://github.com/o/r.git");
  return repo;
}

test("ワークツリーの PR の知らせ: ワークツリーがなければ GitHub に聞かない。マージ済みの PR は（前に開いているのを見ていなくても）知らせる", async () => {
  const { call, api, project, prFake, prWatch, bus } = setup({ features: ["worktrees", "github"] });
  gitRepo({ dir: project.repo_path, files: { "a.txt": "a\n" } });
  const events: BusEvent[] = [];
  bus.subscribe((e) => events.push(e));

  await prWatch.checkAll();
  assert.equal(prFake.asked, 0);
  assert.deepEqual((await call("GET", "/api/worktree-prs")).body, []);

  const worktrees = (await api("POST /api/projects/:projectId/git/worktrees", { params: { projectId: project.id }, body: { branch: "feat/x" } })).body;
  const folder = worktrees.find((w) => w.branch === "feat/x")!.path;

  // 開いている PR だけなら知らせない
  prFake.prs = [merged(4, "feat/x", "OPEN")];
  await prWatch.checkAll();
  assert.equal(prFake.asked, 1);
  assert.deepEqual(prWatch.list(), []);

  prFake.prs = [merged(4, "feat/x")];
  await prWatch.checkAll();
  const notices = (await call("GET", "/api/worktree-prs")).body as WorktreePrNotice[];
  assert.deepEqual(notices, [
    { project_id: project.id, worktree: folder, branch: "feat/x", pr: { number: 4, title: "PR 4", url: "https://github.com/o/r/pull/4", state: "MERGED" }, dismissed: false, cleaning: false },
  ]);
  assert.ok(events.some((e) => e.type === "worktree_prs" && e.project_id === project.id && e.notices.length === 1));

  // ウィンドウに戻ったときの取り直しは、30 秒以内ならまとめる（GitHub に聞き直さない）
  await call("POST", "/api/worktree-prs/refresh");
  assert.equal(prFake.asked, 2);

  // gh が失敗しても、前の知らせのまま
  prFake.fail = true;
  await prWatch.checkAll();
  assert.equal(prWatch.list().length, 1);
  prFake.fail = false;
});

test("ワークツリーの PR の知らせ: 確認を閉じたら DB に覚えて出し直さない。ワークツリーを消したら、GitHub に聞かずに知らせと覚えが消える", async () => {
  const { call, api, project, store, prFake, prWatch, bus } = setup({ features: ["worktrees", "github"] });
  gitRepo({ dir: project.repo_path, files: { "a.txt": "a\n" } });
  const worktrees = (await api("POST /api/projects/:projectId/git/worktrees", { params: { projectId: project.id }, body: { branch: "fix/y" } })).body;
  const folder = worktrees.find((w) => w.branch === "fix/y")!.path;
  prFake.prs = [merged(9, "fix/y", "CLOSED")];
  await prWatch.checkAll();
  assert.equal(prWatch.list()[0].dismissed, false);

  const events: BusEvent[] = [];
  bus.subscribe((e) => events.push(e));
  assert.equal((await call("POST", `/api/projects/${project.id}/worktree-prs/9/dismiss`)).status, 204);
  assert.equal(prWatch.list()[0].dismissed, true);
  assert.ok(events.some((e) => e.type === "worktree_prs" && e.notices[0]?.dismissed === true));
  assert.deepEqual([...store.prNotices.dismissed(project.id)], [9]);
  // 次に確かめても閉じたまま
  await prWatch.checkAll();
  assert.equal(prWatch.list()[0].dismissed, true);
  // 知らせのない PR は 404
  assert.equal((await call("POST", `/api/projects/${project.id}/worktree-prs/10/dismiss`)).status, 404);

  // 消している間は「片付け中」を配り、消せなければ戻す（コミットしていない変更があるのに force なし = 400）
  writeFileSync(path.join(folder, "wip.txt"), "wip\n");
  events.length = 0;
  const removePath = "POST /api/projects/:projectId/git/worktrees/remove";
  assert.equal((await api(removePath, { params: { projectId: project.id }, body: { path: folder, delete_branch: true } })).status, 400);
  const cleaningFlags = events.flatMap((e) => (e.type === "worktree_prs" ? e.notices.map((n) => n.cleaning) : []));
  assert.deepEqual(cleaningFlags, [true, false]);
  assert.equal(prWatch.list()[0].cleaning, false);

  const asked = prFake.asked;
  events.length = 0;
  assert.equal((await api(removePath, { params: { projectId: project.id }, body: { path: folder, delete_branch: true, force: true } })).status, 200);
  assert.ok(events.some((e) => e.type === "worktree_prs" && e.notices[0]?.cleaning === true));
  assert.deepEqual(prWatch.list(), []);
  assert.equal(prFake.asked, asked);
  assert.ok(events.some((e) => e.type === "worktree_prs" && e.notices.length === 0));
  assert.deepEqual([...store.prNotices.dismissed(project.id)], []);
});

const CLEANUP: PrCleanupBody = { worktree_action: "both", chat_action: "archive", force: false, down_volumes: false, drop_db_connections: false, close_terminals: true };

test("スマホで選んだ片付け: すぐ 202 で返し、ワークツリーを消してチャットをアーカイブし、結果をこの Mac の通知で知らせる（押すとプロジェクトのチャットの一覧）", async () => {
  const { api, project, prFake, prWatch, notifyFake } = setup({ features: ["worktrees", "github", "notifications"] });
  gitRepo({ dir: project.repo_path, files: { "a.txt": "a\n" } });
  const worktrees = (await api("POST /api/projects/:projectId/git/worktrees", { params: { projectId: project.id }, body: { branch: "feat/p" } })).body;
  const folder = worktrees.find((w) => w.branch === "feat/p")!.path;
  const chat = (await api("POST /api/projects/:projectId/chats", { params: { projectId: project.id }, body: { text: "hi", worktree_path: folder } })).body;
  await until(async () => (await api("GET /api/chats/:chatId", { params: { chatId: chat.id } })).body.chat.status === "completed");
  // 閉じた PR（マージされていないので本体のプルはしない）
  prFake.prs = [merged(21, "feat/p", "CLOSED")];
  await prWatch.checkAll();

  const path = "POST /api/projects/:projectId/worktree-prs/:prNumber/cleanup";
  // 知らせのない PR は 404、形の違う選び方は 400
  assert.equal((await api(path, { params: { projectId: project.id, prNumber: 99 }, body: CLEANUP })).status, 404);
  assert.equal((await api(path, { params: { projectId: project.id, prNumber: 21 }, body: { ...CLEANUP, worktree_action: "all" as never } })).status, 400);

  assert.equal((await api(path, { params: { projectId: project.id, prNumber: 21 }, body: { ...CLEANUP, worktree_action: "worktree" } })).status, 202);
  await until(() => notifyFake.notified.some((n) => n.kind === "pr_cleanup"));
  assert.deepEqual(prWatch.list(), []);
  assert.notEqual((await api("GET /api/chats/:chatId", { params: { chatId: chat.id } })).body.chat.archived_at, null);
  const notice = notifyFake.notified.find((n) => n.kind === "pr_cleanup")!;
  assert.deepEqual(notice.target, { kind: "project", project_id: project.id });
  assert.equal(notice.push.body, "片付けました");
  assert.match(notice.push.title, /^PR #21「.+」の片付け$/);
});

test("スマホで選んだ片付け: 消せなければチャットはそのままで、失敗と理由を知らせる（押すとそのチャット）", async () => {
  const { api, project, prFake, prWatch, notifyFake } = setup({ features: ["worktrees", "github", "notifications"] });
  gitRepo({ dir: project.repo_path, files: { "a.txt": "a\n" } });
  const worktrees = (await api("POST /api/projects/:projectId/git/worktrees", { params: { projectId: project.id }, body: { branch: "feat/q" } })).body;
  const folder = worktrees.find((w) => w.branch === "feat/q")!.path;
  const chat = (await api("POST /api/projects/:projectId/chats", { params: { projectId: project.id }, body: { text: "hi", worktree_path: folder } })).body;
  await until(async () => (await api("GET /api/chats/:chatId", { params: { chatId: chat.id } })).body.chat.status === "completed");
  prFake.prs = [merged(22, "feat/q")];
  await prWatch.checkAll();
  // コミットしていない変更があるのに force なし = 消せない
  writeFileSync(path.join(folder, "wip.txt"), "wip\n");
  const route = "POST /api/projects/:projectId/worktree-prs/:prNumber/cleanup";
  assert.equal((await api(route, { params: { projectId: project.id, prNumber: 22 }, body: CLEANUP })).status, 202);
  await until(() => notifyFake.notified.some((n) => n.kind === "pr_cleanup"));
  const notice = notifyFake.notified.find((n) => n.kind === "pr_cleanup")!;
  assert.match(notice.push.body, /^できませんでした: .*コミットしていない変更/);
  assert.deepEqual(notice.target, { kind: "chat", project_id: project.id, chat_id: chat.id });
  assert.equal((await api("GET /api/chats/:chatId", { params: { chatId: chat.id } })).body.chat.archived_at, null);
  assert.equal(prWatch.list().length, 1);
  assert.equal(prWatch.list()[0].cleaning, false);
});

test("スマホで選んだ片付け: 消えたあとで控えを合わせられなくても、チャットのアーカイブまで続け、戻し方を添えて知らせる", async () => {
  const { api, project, prFake, prWatch, notifyFake } = setup({ features: ["worktrees", "github", "notifications"] });
  gitRepo({ dir: project.repo_path, files: { "a.txt": "a\n" } });
  const worktrees = (await api("POST /api/projects/:projectId/git/worktrees", { params: { projectId: project.id }, body: { branch: "feat/w" } })).body;
  const folder = worktrees.find((w) => w.branch === "feat/w")!.path;
  const chat = (await api("POST /api/projects/:projectId/chats", { params: { projectId: project.id }, body: { text: "hi", worktree_path: folder } })).body;
  await until(async () => (await api("GET /api/chats/:chatId", { params: { chatId: chat.id } })).body.chat.status === "completed");
  prFake.prs = [merged(24, "feat/w", "CLOSED")];
  await prWatch.checkAll();
  const next = breakTrashCopyOf(project.repo_path, ["feat/w"]);
  assert.equal((await api("POST /api/projects/:projectId/worktree-prs/:prNumber/cleanup", { params: { projectId: project.id, prNumber: 24 }, body: CLEANUP })).status, 202);
  await until(() => notifyFake.notified.some((n) => n.kind === "pr_cleanup"));
  const { body } = notifyFake.notified.find((n) => n.kind === "pr_cleanup")!.push;
  assert.ok(body.startsWith("片付けました。") && body.includes(`git branch feat/w ${next}`), body);
  assert.notEqual((await api("GET /api/chats/:chatId", { params: { chatId: chat.id } })).body.chat.archived_at, null);
});

test("スマホで選んだ片付け: ディスクが外れているかもしれなければ、片付けずに理由を知らせる", async () => {
  const { api, project, prFake, prWatch, notifyFake } = setup({ features: ["worktrees", "github", "notifications"] });
  const { git } = gitRepo({ dir: project.repo_path, files: { "a.txt": "a\n" } });
  const worktrees = (await api("POST /api/projects/:projectId/git/worktrees", { params: { projectId: project.id }, body: { branch: "feat/disk" } })).body;
  // ロックの付いたワークツリーは、フォルダがなくても git が prunable を付けないので、知らせに出る
  const gone = moveToMissingDisk(worktrees.find((w) => w.branch === "feat/disk")!.root);
  git("worktree", "lock", gone);
  forgetWorktrees(project.repo_path);
  prFake.prs = [merged(23, "feat/disk", "CLOSED")];
  await prWatch.checkAll();
  assert.equal((await api("POST /api/projects/:projectId/worktree-prs/:prNumber/cleanup", { params: { projectId: project.id, prNumber: 23 }, body: { ...CLEANUP, force: true } })).status, 202);
  await until(() => notifyFake.notified.some((n) => n.kind === "pr_cleanup"));
  assert.match(notifyFake.notified.find((n) => n.kind === "pr_cleanup")!.push.body, /^できませんでした: .*ディスク「kickoff-test-no-disk」が見えません/);
  assert.match(git("worktree", "list", "--porcelain"), /branch refs\/heads\/feat\/disk/);
});

test("PR の知らせを見せたあとで別のブランチに替わっていたら、Mac からもスマホからも、替わったあとのブランチを消さずに知らせを消す", async () => {
  const { api, project, prFake, prWatch, notifyFake } = setup({ features: ["worktrees", "github", "notifications"] });
  const { git } = gitRepo({ dir: project.repo_path, files: { "a.txt": "a\n" } });
  const worktrees = (await api("POST /api/projects/:projectId/git/worktrees", { params: { projectId: project.id }, body: { branch: "feat/done" } })).body;
  const folder = worktrees.find((w) => w.branch === "feat/done")!.path;
  prFake.prs = [merged(25, "feat/done")];
  const noticeThenSwitch = async (next: string) => {
    gitIn(folder)("switch", "-q", "feat/done");
    forgetWorktrees(project.repo_path);
    await prWatch.checkAll();
    assert.equal(prWatch.list().length, 1);
    gitIn(folder)("switch", "-q", "-c", next);
  };

  await noticeThenSwitch("next-mac");
  const refused = await api("POST /api/projects/:projectId/git/worktrees/remove", { params: { projectId: project.id }, body: { path: folder, force: true, delete_branch: true, seen_branch: "feat/done" } });
  assert.equal(refused.status, 400);
  assert.match(errorOf(refused), /ブランチかコミットが変わりました/);
  assert.deepEqual(prWatch.list(), []);

  await noticeThenSwitch("next-phone");
  assert.equal((await api("POST /api/projects/:projectId/worktree-prs/:prNumber/cleanup", { params: { projectId: project.id, prNumber: 25 }, body: { ...CLEANUP, force: true } })).status, 202);
  await until(() => notifyFake.notified.some((n) => n.kind === "pr_cleanup"));
  assert.match(notifyFake.notified.find((n) => n.kind === "pr_cleanup")!.push.body, /^できませんでした: .*ブランチかコミットが変わりました/);
  assert.deepEqual(prWatch.list(), []);
  assert.deepEqual(git("branch", "--format=%(refname:short)").trim().split("\n"), ["feat/done", "main", "next-mac", "next-phone"]);
});

test("ワークツリーのブランチをターミナルで切り替えたら、GitHub に聞き直さずに知らせを消す", async () => {
  const { api, project, bus, prFake, prWatch } = setup({ features: ["worktrees", "github"] });
  gitRepo({ dir: project.repo_path, files: { "a.txt": "a\n" } });
  const worktrees = (await api("POST /api/projects/:projectId/git/worktrees", { params: { projectId: project.id }, body: { branch: "feat/done" } })).body;
  prFake.prs = [merged(26, "feat/done")];
  await prWatch.checkAll();
  assert.equal(prWatch.list().length, 1);
  gitIn(worktrees.find((w) => w.branch === "feat/done")!.path)("switch", "-q", "-c", "next");
  // HEAD の見張りが出す知らせ（見張りそのものは routes.worktrees.test.ts）
  forgetWorktrees(project.repo_path);
  bus.publish({ type: "worktrees_changed", project_id: project.id });
  await until(() => prWatch.list().length === 0);
  assert.equal(prFake.asked, 1);
});

test("プロジェクトの GitHub の連携: 設定の「GitHub」にアカウント・GitHub の remote・自動の連携先を返し、見張りをオフにすると知らせが消えて GitHub に聞かない", async () => {
  const { call, api, project, prFake, prWatch, store } = setup({ features: ["worktrees", "github"] });
  const dir = project.repo_path;
  plainRepo({ dir, files: { "a.txt": "a\n" } });
  execFileSync("git", ["remote", "add", "origin", "https://github.com/me/r.git"], { cwd: dir });
  execFileSync("git", ["remote", "add", "upstream", "git@github.com:org/r.git"], { cwd: dir });
  execFileSync("git", ["remote", "add", "backup", "/tmp/elsewhere.git"], { cwd: dir });

  const github = (await call("GET", `/api/projects/${project.id}/github`)).body as ProjectGitHub;
  assert.deepEqual(github.accounts.map((a) => a.login), ["me", "work"]);
  assert.deepEqual(github.remotes.map((r) => r.name), ["origin", "upstream"]);
  assert.equal(github.auto_remote, "upstream");
  assert.equal(github.repo, "org/r");

  // 連携先とアカウントを選ぶ
  const patched = (await api("PATCH /api/projects/:projectId", { params: { projectId: project.id }, body: { github_remote: "origin", github_account: "work" } })).body;
  assert.equal(patched.github_remote, "origin");
  assert.equal(patched.github_account, "work");
  assert.equal(((await call("GET", `/api/projects/${project.id}/github`)).body as ProjectGitHub).repo, "me/r");
  // 空の名前は断る・null で自動に戻す
  assert.equal((await api("PATCH /api/projects/:projectId", { params: { projectId: project.id }, body: { github_remote: "" } })).status, 400);
  assert.equal(((await api("PATCH /api/projects/:projectId", { params: { projectId: project.id }, body: { github_remote: null, github_account: null } })).body).github_remote, null);

  // 見張り: マージ済みの PR を知らせたあと、オフにすると消え、聞き直さない
  await api("POST /api/projects/:projectId/git/worktrees", { params: { projectId: project.id }, body: { branch: "feat/z" } });
  // 手元のブランチは origin（me の fork）に置くので、PR も me の fork から
  prFake.prs = [{ ...merged(3, "feat/z"), head_owner: "me", is_cross: true }];
  await prWatch.checkAll();
  assert.equal(prWatch.list().length, 1);
  assert.equal(((await api("PATCH /api/projects/:projectId", { params: { projectId: project.id }, body: { pr_watch: false } })).body).pr_watch, false);
  await prWatch.checkProject(project.id);
  assert.deepEqual(prWatch.list(), []);
  const asked = prFake.asked;
  await prWatch.checkAll();
  assert.equal(prFake.asked, asked);
  assert.deepEqual(prWatch.list(), []);
  // オンに戻すと、また知らせる。スマホの「次回から表示しない」でも切れる
  await api("PATCH /api/projects/:projectId", { params: { projectId: project.id }, body: { pr_watch: true } });
  await prWatch.checkProject(project.id);
  assert.equal(prWatch.list().length, 1);
  assert.equal((await api("POST /api/projects/:projectId/worktree-prs/stop-watching", { params: { projectId: project.id } })).status, 204);
  assert.equal(store.projects.get(project.id)?.pr_watch, false);
  assert.deepEqual(prWatch.list(), []);
  await api("PATCH /api/projects/:projectId", { params: { projectId: project.id }, body: { pr_watch: true } });
  await prWatch.checkProject(project.id);
  assert.equal(prWatch.list().length, 1);
});
