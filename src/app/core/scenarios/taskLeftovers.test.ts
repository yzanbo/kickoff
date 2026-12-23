// 機能をまたぐ筋書き: 残ったワークツリーとブランチの片付け（tasks の計画と手順）× 使ったブランチの記録 × 本物のワークツリー（worktrees）。
// つないだチャットが離れたあと・フォルダだけ消えたあと・ブランチだけ残ったあとも片付けられ、ほかで使っているものは出さない
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import type { BranchItem, ClosingBody, ClosingItem, ClosingOutcome, ClosingPick, ClosingPlan, WorktreeItem } from "@shared/tasks/closing";
import { setup, until } from "@/app/core/testing/testServer";
import { chatOf, sendAndWait } from "@/features/chat/core/testing";
import { gitIn, gitRepo } from "@/foundation/core/testing/gitRepo";

/** Git のプロジェクトと、完了確認のタスク・ワークツリーのチャット・片付けの操作 */
function setupLeftovers() {
  const ctx = setup();
  const projectId = ctx.project.id;
  const repo = ctx.project.repo_path;
  const { git } = gitRepo({ dir: repo, files: { "a.txt": "a\n" } });
  const recorded = (number: number) =>
    (ctx.k.db.prepare("SELECT b.name FROM task_branches b JOIN tasks t ON t.id = b.task_id WHERE t.number = ? ORDER BY b.id").all(number) as { name: string }[]).map((r) => r.name);
  /** ワークツリーのチャットを始める */
  const chatIn = async (branch: string) => {
    const id = await sendAndWait(ctx, { projectId, text: "並行で", body: { new_worktree_branch: branch } });
    return { id, wt: (await chatOf(ctx, id)).worktree_path! };
  };
  const link = async (number: number, chatId: number, relink = false) =>
    assert.equal((await ctx.api("POST /api/projects/:projectId/tasks/:number/chats", { params: { projectId, number }, body: { chat_id: chatId, relink } })).status, 201);
  /** 完了確認のタスク（番号は作った順）と、つないだチャット。ブランチが記録されるまで待つ */
  const task = async (number: number, chats: { id: number }[], branches: string[]) => {
    const params = { projectId, number };
    assert.equal((await ctx.api("POST /api/projects/:projectId/tasks", { params: { projectId }, body: { name: `片付け ${number}` } })).status, 201);
    assert.equal((await ctx.api("PATCH /api/projects/:projectId/tasks/:number", { params, body: { state: "done_checking", via: "menu" } })).status, 200);
    for (const { id } of chats) await link(number, id);
    await until(() => recorded(number).length >= branches.length);
    assert.deepEqual(recorded(number).sort(), [...branches].sort());
    return {
      plan: async () => (await ctx.api("GET /api/projects/:projectId/tasks/:number/cleanup", { params, query: {} })).body as ClosingPlan,
      close: async (picks: ClosingPick[], body: Partial<ClosingBody> = {}) =>
        (await ctx.api("POST /api/projects/:projectId/tasks/:number/cleanup", { params, body: { to: "done", archive_chats: false, picks, window_id: null, ...body } })).body as ClosingOutcome,
    };
  };
  /** チャットを本体へ移す（ワークツリーは残る） */
  const leave = async (chatId: number) => assert.equal((await ctx.api("POST /api/chats/:chatId/workplace", { params: { chatId }, body: { worktree_path: null } })).status, 200);
  const branches = () => git("for-each-ref", "--format=%(refname:short)", "refs/heads").trim().split("\n");
  const trash = () => ctx.store.trash.list(projectId).map((t) => `${t.kind} ${t.label}`);
  return { ...ctx, repo, git, chatIn, link, task, leave, branches, recorded, trash };
}

const worktreeOf = (plan: ClosingPlan): WorktreeItem => {
  const [item] = plan.items;
  if (item?.kind !== "worktree") throw new Error(`ワークツリーでない: ${JSON.stringify(plan.items)}`);
  return item;
};
const branchOf = (plan: ClosingPlan): BranchItem => {
  const [item] = plan.items;
  if (item?.kind !== "branch") throw new Error(`ブランチでない: ${JSON.stringify(plan.items)}`);
  return item;
};
/** 消すと選んだ形（ブランチも） */
const pickOf = (i: ClosingItem, delete_branch = true): ClosingPick =>
  i.kind === "branch"
    ? { kind: "branch", branch: i.branch, seen: i.loss }
    : { kind: "worktree", path: i.path, branch: i.branch, folder: i.folder, delete_branch, seen: i.loss, down_volumes: false, drop_db_connections: false, close_terminals: false };
const reasonOf = (outcome: ClosingOutcome): string => (outcome.kind === "changed" ? outcome.reason : `出し直していない: ${JSON.stringify(outcome)}`);

test("チャットが本体へ移ったあとに残ったワークツリーも出し、ブランチごと消せる。終わっていないほかのタスクにも記録があれば、名前を添える", async () => {
  const t = setupLeftovers();
  const chat = await t.chatIn("feat/left");
  const first = await t.task(1, [chat], ["feat/left"]);
  await t.task(2, [], []);
  await t.link(2, chat.id, true);
  await until(() => t.recorded(2).length === 1);
  // つなぎ替えた先のタスクのチャットがいま使っている間は、前のタスクには出さない
  assert.deepEqual((await first.plan()).items, []);
  await t.leave(chat.id);
  const plan = await first.plan();
  const item = worktreeOf(plan);
  assert.deepEqual([item.path, item.used_before, item.folder, item.drift, item.users], [chat.wt, true, "present", "same", []]);
  assert.deepEqual(item.also_in, [{ number: 2, name: "片付け 2", project: null }]);
  assert.equal((await first.close([pickOf(item)])).kind, "finished");
  assert.deepEqual([fs.existsSync(chat.wt), t.branches()], [false, ["main"]]);
  // 記録は残す（GitHub 側だけに残ったものを、あとで出すのに要る）
  assert.deepEqual(t.recorded(1), ["feat/left"]);
});

test("ワークツリーが先に消えて残ったブランチを出し、消すとゴミ箱に入る。続きのコミットか別の作業かで、違いを分ける", async () => {
  const t = setupLeftovers();
  const chat = await t.chatIn("feat/only");
  gitIn(chat.wt)("commit", "-q", "--allow-empty", "-m", "作業");
  const task = await t.task(1, [chat], ["feat/only"]);
  await t.leave(chat.id);
  t.git("worktree", "remove", "--force", chat.wt);
  assert.equal(branchOf(await task.plan()).drift, "same");
  const tip = t.git("rev-parse", "feat/only").trim();
  const child = (parent: string, message: string) => t.git("commit-tree", `${parent}^{tree}`, "-p", parent, "-m", message).trim();
  t.git("branch", "-f", "feat/only", child(tip, "続き"));
  assert.equal(branchOf(await task.plan()).drift, "added");
  t.git("branch", "-f", "feat/only", child("main", "別の作業"));
  const other = branchOf(await task.plan());
  assert.deepEqual([other.drift, other.loss.only_here, other.loss.changes], ["other", { ok: true, count: 1 }, { ok: true, count: 0 }]);
  // 見せたあとで先が動いたら、消さずに出し直す
  t.git("branch", "-f", "feat/only", tip);
  assert.match(reasonOf(await task.close([pickOf(other)])), /ブランチ「feat\/only」を消すと失うものが増えました/);
  assert.equal((await task.close([pickOf(branchOf(await task.plan()))])).kind, "finished");
  assert.deepEqual([t.branches(), t.trash()], [["main"], ["branch ブランチ feat/only"]]);
});

test("フォルダだけ消えたワークツリーは、記録だけか、記録とブランチを片付けられる。ほかのフォルダのない記録には触らない", async () => {
  const t = setupLeftovers();
  const [a, b, other] = [await t.chatIn("feat/a"), await t.chatIn("feat/b"), await t.chatIn("feat/other")];
  const task = await t.task(1, [a, b], ["feat/a", "feat/b"]);
  await t.leave(b.id);
  for (const { wt } of [a, b, other]) fs.rmSync(wt, { recursive: true });
  const { items } = await task.plan();
  assert.deepEqual(items.map((i) => i.kind === "worktree" && [i.branch, i.folder, i.used_before]), [["feat/a", "missing", false], ["feat/b", "missing", true]]);
  assert.equal((await task.close([pickOf(items[0]!, false), pickOf(items[1]!)])).kind, "finished");
  assert.deepEqual(t.branches(), ["feat/a", "feat/other", "main"]);
  const rows = t.git("worktree", "list", "--porcelain");
  assert.deepEqual([a, b, other].map(({ wt }) => rows.includes(wt)), [false, false, true]);
  assert.equal((await chatOf(t, a.id)).worktree_path, null);
});

test("見せたあとで変わっていたら、何も消さずに出し直す: フォルダが戻った・ほかのタスクのチャットが使い始めた", async () => {
  const t = setupLeftovers();
  const chat = await t.chatIn("feat/back");
  const task = await t.task(1, [chat], ["feat/back"]);
  await t.leave(chat.id);
  const away = path.join(path.dirname(chat.wt), "away");
  fs.renameSync(chat.wt, away);
  const missing = worktreeOf(await task.plan());
  assert.equal(missing.folder, "missing");
  fs.renameSync(away, chat.wt);
  assert.match(reasonOf(await task.close([pickOf(missing, false)])), /フォルダの様子が変わりました/);
  const present = worktreeOf(await task.plan());
  const user = await sendAndWait(t, { projectId: t.project.id, text: "続きを", body: { worktree_path: chat.wt } });
  await t.task(2, [{ id: user }], ["feat/back"]);
  assert.match(reasonOf(await task.close([pickOf(present)])), /いまは片付けられません/);
  assert.deepEqual([fs.existsSync(chat.wt), t.branches()], [true, ["feat/back", "main"]]);
});

test("出さない: 本体が取り出している・既定のブランチ・リベースの途中・別のリポジトリで記録したブランチ", async () => {
  const t = setupLeftovers();
  const names = ["feat/main", "develop", "feat/rebasing", "feat/foreign"];
  const chats: { id: number; wt: string }[] = [];
  for (const name of names) chats.push(await t.chatIn(name));
  const task = await t.task(1, chats, names);
  for (const { id } of chats) await t.leave(id);
  const rebasing = chats[2]!.wt;
  for (const { wt } of chats) if (wt !== rebasing) t.git("worktree", "remove", "--force", wt);
  assert.equal((await task.plan()).items.length, 4);
  t.git("checkout", "-q", "feat/main");
  // リモートの既定のブランチ（origin/HEAD が指すもの）
  t.git("update-ref", "refs/remotes/origin/develop", "main");
  t.git("symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/develop");
  t.k.db.prepare("UPDATE task_branches SET tip = ? WHERE name = 'feat/foreign'").run("1".repeat(40));
  // 1 つ目のコミットで止まるリベース
  gitIn(rebasing)("commit", "-q", "--allow-empty", "-m", "途中");
  assert.throws(() => gitIn(rebasing)("rebase", "-q", "--exec", "false", "HEAD~1"));
  assert.deepEqual((await task.plan()).items, []);
});
