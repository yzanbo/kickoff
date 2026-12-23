// 機能をまたぐ筋書き: 残ったワークツリーとブランチの片付け（tasks の計画と手順）× 使ったブランチの記録 × 本物のワークツリー（worktrees）。
// つないだチャットが離れたあと・フォルダだけ消えたあと・ブランチだけ残ったあとも片付けられ、ほかで使っているものは出さない
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { onTestFinished, test } from "vitest";
import type { BranchItem, ClosingItem, ClosingOutcome, ClosingPick, ClosingPlan, WorktreeItem } from "@shared/tasks/closing";
import { cleanupSubjectOf, cleanupSubjectText } from "@shared/worktrees/cleanup";
import { setupLeftovers } from "@/app/core/testing/leftoverTasks";
import { errorOf, until } from "@/app/core/testing/testServer";
import { breakTrashCopyOf } from "@/app/core/testing/unsavedTip";
import { chatOf, isBusy, sendAndWait } from "@/features/chat/core/testing";
import { gitIn, gitRepo } from "@/foundation/core/testing/gitRepo";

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
const pickOf = (i: ClosingItem, delete_branch = true): ClosingPick => {
  if (i.kind === "remote_branch") throw new Error(`手元のものでない: ${i.branch}`);
  if (i.kind === "branch") return { kind: "branch", branch: i.branch, delete_remote: null, seen: i.loss };
  return { kind: "worktree", path: i.path, branch: i.branch, folder: i.folder, delete_branch, delete_remote: null, seen: i.loss, down_volumes: false, drop_db_connections: false, close_terminals: false };
};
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
  const notices: string[] = [];
  onTestFinished(t.bus.subscribe((e) => void (e.type === "worktree_cleanup" && notices.push(`${e.state} ${cleanupSubjectText(cleanupSubjectOf(e))} ${e.window_id}`))));
  assert.equal((await task.close([pickOf(branchOf(await task.plan()))], { window_id: "main" })).kind, "finished");
  assert.deepEqual([t.branches(), t.trash()], [["main"], ["branch ブランチ feat/only（取り込んでいないコミット 1 個）"]]);
  // 頼んだウィンドウが「ブランチ「…」を消しました」を出せるように、済んだことだけを知らせる
  assert.deepEqual(notices, ["removed ブランチ「feat/only」 main"]);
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

test("出さない: 本体が取り出している・既定のブランチ・リベース（一緒に動かすブランチも）と bisect の途中・別のリポジトリで記録したブランチ", async () => {
  const t = setupLeftovers();
  const names = ["feat/main", "develop", "feat/rebasing", "feat/foreign", "feat/stacked", "feat/bisecting"];
  const chats: { id: number; wt: string }[] = [];
  for (const name of names) chats.push(await t.chatIn(name));
  const task = await t.task(1, chats, names);
  for (const { id } of chats) await t.leave(id);
  const [rebasing, bisecting] = [chats[2]!.wt, chats[5]!.wt];
  for (const { wt } of chats) if (wt !== rebasing && wt !== bisecting) t.git("worktree", "remove", "--force", wt);
  assert.equal((await task.plan()).items.length, names.length);
  t.git("checkout", "-q", "feat/main");
  // リモートの既定のブランチ（origin/HEAD が指すもの）
  t.git("update-ref", "refs/remotes/origin/develop", "main");
  t.git("symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/develop");
  t.k.db.prepare("UPDATE task_branches SET tip = ? WHERE name = 'feat/foreign'").run("1".repeat(40));
  // 1 つ目のコミットで止まる、重ねたブランチも一緒に動かすリベース
  for (const message of ["1", "2"]) gitIn(rebasing)("commit", "-q", "--allow-empty", "-m", message);
  t.git("branch", "-f", "feat/stacked", "feat/rebasing~1");
  assert.throws(() => gitIn(rebasing)("rebase", "-q", "--update-refs", "--exec", "false", "HEAD~2"));
  for (const message of ["1", "2", "3"]) gitIn(bisecting)("commit", "-q", "--allow-empty", "-m", message);
  gitIn(bisecting)("bisect", "start", "HEAD", "HEAD~3");
  assert.deepEqual((await task.plan()).items, []);
});

test("ワークツリーをプロジェクトの本体として登録していれば、残ったものに出さず、どの入口からも消せない", async () => {
  const t = setupLeftovers();
  const chat = await t.chatIn("feat/home");
  const task = await t.task(1, [chat], ["feat/home"]);
  const shown = worktreeOf(await task.plan());
  t.store.projects.create({ name: "もう 1 つの本体", repo_path: chat.wt, provider: "claude" });
  assert.deepEqual((await task.plan()).items, []);
  assert.equal((await task.close([pickOf(shown)])).kind, "changed");
  await t.leave(chat.id);
  assert.deepEqual((await task.plan()).items, []);
  const res = await t.api("POST /api/projects/:projectId/git/worktrees/remove", { params: { projectId: t.project.id }, body: { path: chat.wt, force: true, delete_branch: true } });
  assert.deepEqual([res.status, errorOf(res)], [400, "プロジェクト「もう 1 つの本体」のフォルダなので消せません"]);
  assert.deepEqual([fs.existsSync(chat.wt), t.branches()], [true, ["feat/home", "main"]]);
});

test("本体として登録したワークツリーのプロジェクトのチャットが、別のワークツリーを使っていれば、使っているチャットに数え、消したら本体へ戻す", async () => {
  const t = setupLeftovers();
  const [home, used] = [await t.chatIn("feat/base"), await t.chatIn("feat/used")];
  const task = await t.task(1, [used], ["feat/used"]);
  await t.leave(used.id);
  assert.deepEqual(worktreeOf(await task.plan()).users, []);
  const other = t.store.projects.create({ name: "ワークツリーが本体", repo_path: home.wt, provider: "claude" });
  const chatId = await sendAndWait(t, { projectId: other.id, text: "別の所で", body: { worktree_path: used.wt } });
  assert.deepEqual(worktreeOf(await task.plan()).users, [chatId]);
  assert.equal((await t.api("POST /api/projects/:projectId/git/worktrees/remove", { params: { projectId: t.project.id }, body: { path: used.wt, force: true, delete_branch: false } })).status, 200);
  assert.equal((await chatOf(t, chatId)).worktree_path, null);
});

test("プロジェクトに登録したフォルダの綴りが、git の返す綴りと違っても、そのチャットを使っているチャットに数える", async () => {
  const t = setupLeftovers();
  // 濁点の分かれた綴り（Finder で付けた名前はこの形になることがある）。git は、つながった綴りで返す
  const name = "がめん".normalize("NFD");
  fs.mkdirSync(path.join(t.repo, name));
  fs.writeFileSync(path.join(t.repo, name, "a.txt"), "a\n");
  t.git("add", "-A");
  t.git("commit", "-q", "-m", "フォルダを足す");
  const inner = t.store.projects.create({ name: "中のフォルダ", repo_path: path.join(t.repo, name), provider: "claude" });
  const chatId = await sendAndWait(t, { projectId: inner.id, text: "並行で", body: { new_worktree_branch: "feat/spelling" } });
  const root = gitIn((await chatOf(t, chatId)).worktree_path!)("rev-parse", "--show-toplevel").trim();
  const remove = () => t.api("POST /api/projects/:projectId/git/worktrees/remove", { params: { projectId: t.project.id }, body: { path: root, force: true, delete_branch: true } });
  const release = t.provider.hold();
  await t.api("POST /api/chats/:chatId/messages", { params: { chatId }, body: { text: "続き" } });
  await until(() => isBusy(t, chatId));
  assert.deepEqual([(await remove()).status, fs.existsSync(root)], [409, true]);
  release();
  await until(async () => !(await isBusy(t, chatId)));
  assert.equal((await remove()).status, 200);
  assert.deepEqual([fs.existsSync(root), (await chatOf(t, chatId)).worktree_path], [false, null]);
});

test("別のリポジトリに替わったフォルダを本体として登録していても、古い記録だけを片付けられる。いまあるフォルダには触らない", async () => {
  const t = setupLeftovers();
  const chat = await t.chatIn("feat/replaced");
  const task = await t.task(1, [chat], ["feat/replaced"]);
  await t.leave(chat.id);
  fs.rmSync(chat.wt, { recursive: true });
  gitRepo({ dir: chat.wt, files: { "別のもの.txt": "b\n" } });
  t.store.projects.create({ name: "替わったあとの本体", repo_path: chat.wt, provider: "claude" });
  const item = worktreeOf(await task.plan());
  assert.equal(item.folder, "replaced");
  assert.equal((await task.close([pickOf(item)])).kind, "finished");
  assert.deepEqual([fs.existsSync(path.join(chat.wt, "別のもの.txt")), t.branches()], [true, ["main"]]);
  assert.equal(t.git("worktree", "list", "--porcelain").includes(chat.wt), false);
});

test("ほかのワークツリーのフォルダが、消すワークツリーの中へのリンクに替わっていても、そこで作業中のチャットを見落とさない", async () => {
  const t = setupLeftovers();
  fs.mkdirSync(path.join(t.repo, "app"));
  fs.writeFileSync(path.join(t.repo, "app", "a.txt"), "a\n");
  t.git("add", "-A");
  t.git("commit", "-q", "-m", "フォルダを足す");
  const inner = t.store.projects.create({ name: "中のフォルダ", repo_path: path.join(t.repo, "app"), provider: "claude" });
  const linked = await t.chatIn("feat/a-linked");
  const chatId = await sendAndWait(t, { projectId: inner.id, text: "並行で", body: { new_worktree_branch: "feat/kept" } });
  const place = (await chatOf(t, chatId)).worktree_path!;
  fs.rmSync(linked.wt, { recursive: true });
  fs.symlinkSync(place, linked.wt);
  const release = t.provider.hold();
  await t.api("POST /api/chats/:chatId/messages", { params: { chatId }, body: { text: "続き" } });
  await until(() => isBusy(t, chatId));
  const root = path.dirname(place);
  const res = await t.api("POST /api/projects/:projectId/git/worktrees/remove", { params: { projectId: t.project.id }, body: { path: root, force: true, delete_branch: true } });
  release();
  assert.deepEqual([res.status, fs.existsSync(root)], [409, true]);
  await until(async () => !(await isBusy(t, chatId)));
});

test("別のリポジトリに替わったフォルダの記録を外しても、その中に作ったワークツリーのチャットは、作業中でも動かさない", async () => {
  const t = setupLeftovers();
  const { wt } = await t.chatIn("feat/replaced");
  fs.rmSync(wt, { recursive: true });
  gitRepo({ dir: wt, files: { "別のもの.txt": "b\n" } });
  const nested = path.join(wt, ".worktrees", "x");
  gitIn(wt)("worktree", "add", "-q", "-b", "x", nested);
  const other = t.store.projects.create({ name: "替わったあとの本体", repo_path: wt, provider: "claude" });
  const chatId = await sendAndWait(t, { projectId: other.id, text: "中で", body: { worktree_path: nested } });
  const release = t.provider.hold();
  await t.api("POST /api/chats/:chatId/messages", { params: { chatId }, body: { text: "続き" } });
  await until(() => isBusy(t, chatId));
  const res = await t.api("POST /api/projects/:projectId/git/worktrees/remove", { params: { projectId: t.project.id }, body: { path: wt, force: true, delete_branch: true } });
  release();
  assert.equal(res.status, 200, JSON.stringify(res.body));
  await until(async () => !(await isBusy(t, chatId)));
  assert.deepEqual([(await chatOf(t, chatId)).worktree_path, fs.existsSync(nested)], [nested, true]);
});

test("消えたあとの手順が失敗しても、消せなかったとは伝えず、残りの手順を進めて、できなかったことを添える", async () => {
  const t = setupLeftovers();
  const chat = await t.chatIn("feat/after");
  t.assembled.apis.worktrees.onRemoved(() => {
    throw new Error("接続を消せない");
  });
  let notified = false;
  t.assembled.apis.worktrees.onChanged(async () => void (notified = true));
  const res = await t.api("POST /api/projects/:projectId/git/worktrees/remove", { params: { projectId: t.project.id }, body: { path: chat.wt, force: true, delete_branch: true } });
  assert.equal(res.status, 200);
  assert.equal(res.body.warning, "DB の接続の片付けができませんでした（接続を消せない）");
  assert.deepEqual([notified, fs.existsSync(chat.wt), t.branches(), (await chatOf(t, chat.id)).worktree_path], [true, false, ["main"], null]);
});

test("フォルダのない記録は外せたのにブランチを消せなければ、残りの手順を進めて、残ったブランチを知らせる", async () => {
  const t = setupLeftovers();
  const chat = await t.chatIn("feat/kept");
  fs.rmSync(chat.wt, { recursive: true });
  const cleaned: string[] = [];
  t.assembled.apis.worktrees.onRemoved(({ path: folder }) => void cleaned.push(folder));
  // 参照を書きかけの印があると、git はブランチを消せない
  const lock = path.join(t.repo, ".git", "refs", "heads", "feat", "kept.lock");
  t.assembled.apis.worktrees.onBeforeRemove(async () => fs.writeFileSync(lock, ""));
  const res = await t.api("POST /api/projects/:projectId/git/worktrees/remove", { params: { projectId: t.project.id }, body: { path: chat.wt, force: true, delete_branch: true } });
  fs.rmSync(lock);
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.match(res.body.warning ?? "", /^ブランチ「feat\/kept」を消せませんでした（/);
  assert.deepEqual([cleaned, t.branches(), t.trash(), (await chatOf(t, chat.id)).worktree_path], [[chat.wt], ["feat/kept", "main"], [], null]);
  assert.equal(t.git("for-each-ref", "refs/kickoff/trash").trim(), "");
});

test("フォルダのない記録もブランチも、ほかが先に消していたら、消えたものとして進め、ゴミ箱の控えを残す", async () => {
  const t = setupLeftovers();
  const chat = await t.chatIn("feat/both");
  gitIn(chat.wt)("commit", "-q", "--allow-empty", "-m", "作業");
  const tip = t.git("rev-parse", "feat/both").trim();
  const task = await t.task(1, [chat], ["feat/both"]);
  fs.rmSync(chat.wt, { recursive: true });
  const pick = pickOf(worktreeOf(await task.plan()));
  t.assembled.apis.worktrees.onBeforeRemove(async () => {
    t.git("worktree", "prune", "--expire", "now");
    t.git("branch", "-D", "feat/both");
  });
  assert.equal((await task.close([pick])).kind, "finished");
  assert.deepEqual(t.trash(), ["branch ブランチ feat/both（取り込んでいないコミット 1 個）"]);
  assert.equal(t.git("for-each-ref", "--format=%(objectname)", "refs/kickoff/trash").trim(), tip);
  assert.equal((await chatOf(t, chat.id)).worktree_path, null);
});

test("フォルダのない記録を外す直前に、ほかが先に外していても続ける（ブランチは、頼んだときだけ消す）", async () => {
  for (const deleteBranch of [false, true]) {
    const t = setupLeftovers();
    const chat = await t.chatIn("feat/pruned");
    const task = await t.task(1, [chat], ["feat/pruned"]);
    fs.rmSync(chat.wt, { recursive: true });
    const pick = pickOf(worktreeOf(await task.plan()), deleteBranch);
    t.assembled.apis.worktrees.onBeforeRemove(async () => void t.git("worktree", "prune", "--expire", "now"));
    assert.equal((await task.close([pick])).kind, "finished");
    assert.deepEqual(t.branches(), deleteBranch ? ["main"] : ["feat/pruned", "main"]);
    assert.equal((await chatOf(t, chat.id)).worktree_path, null);
  }
});

test("確かめてから消すまでの間に、ブランチが切り替わった・先が動いたものは消さず、ほかは続ける", async () => {
  const t = setupLeftovers();
  const names = ["feat/first", "feat/switched", "feat/moved"];
  const chats: { id: number; wt: string }[] = [];
  for (const name of names) chats.push(await t.chatIn(name));
  const [, switched, moved] = chats;
  const task = await t.task(1, chats, names);
  await t.leave(moved!.id);
  t.git("worktree", "remove", "--force", moved!.wt);
  // 1 つ目を消す直前に、残りの 2 つを外で変える
  t.assembled.apis.worktrees.onBeforeRemove(async ({ branch }) => {
    if (branch !== "feat/first") return;
    gitIn(switched!.wt)("switch", "-q", "-c", "feat/unseen");
    t.git("branch", "-f", "feat/moved", t.git("commit-tree", "main^{tree}", "-p", "main", "-m", "外で足した").trim());
  });
  const outcome = await task.close((await task.plan()).items.map((i) => pickOf(i)));
  if (outcome.kind !== "partial") throw new Error(JSON.stringify(outcome));
  assert.deepEqual(outcome.result.removed.map((r) => r.name), ["feat/first"]);
  assert.deepEqual(outcome.result.failures.map((f) => [f.kind, f.name]), [["worktree", "feat/switched"], ["branch", "feat/moved"]]);
  for (const { reason } of outcome.result.failures) assert.match(reason, /確かめたあとで、.*変わりました/);
  assert.deepEqual([fs.existsSync(switched!.wt), t.branches()], [true, ["feat/moved", "feat/switched", "feat/unseen", "main"]]);
});

test("消えたあとでゴミ箱の控えを合わせられなければ、消えたものに数え、戻し方を伝える", async () => {
  const t = setupLeftovers();
  const chats = [await t.chatIn("feat/folder"), await t.chatIn("feat/alone")];
  for (const { wt } of chats) gitIn(wt)("commit", "-q", "--allow-empty", "-m", wt);
  const task = await t.task(1, chats, ["feat/folder", "feat/alone"]);
  await t.leave(chats[1]!.id);
  t.git("worktree", "remove", "--force", chats[1]!.wt);
  const picks = (await task.plan()).items.map((i) => pickOf(i));
  const next = breakTrashCopyOf(t.repo, ["feat/folder", "feat/alone"]);
  const outcome = await task.close(picks);
  if (outcome.kind !== "partial") throw new Error(JSON.stringify(outcome));
  assert.deepEqual(outcome.result.removed.map((r) => [r.kind, r.name]), [["worktree", "feat/folder"], ["branch", "feat/alone"]]);
  assert.deepEqual(outcome.result.failures.map((f) => [f.kind, f.name]), [["trash_copy", "feat/folder"], ["trash_copy", "feat/alone"]]);
  for (const { name, reason } of outcome.result.failures) assert.ok(reason.includes(`git branch ${name} ${next}`), reason);
  assert.deepEqual([t.branches(), t.trash().length], [["main"], 2]);
});

test("ワークツリーのないブランチを消す直前にも、最後の先を記録する", async () => {
  const t = setupLeftovers();
  const chat = await t.chatIn("feat/last");
  gitIn(chat.wt)("commit", "-q", "--allow-empty", "-m", "1");
  const task = await t.task(1, [chat], ["feat/last"]);
  await t.leave(chat.id);
  t.git("worktree", "remove", "--force", chat.wt);
  const last = t.git("commit-tree", "main^{tree}", "-p", "feat/last", "-m", "2").trim();
  t.git("branch", "-f", "feat/last", last);
  assert.equal((await task.close([pickOf(branchOf(await task.plan()))])).kind, "finished");
  assert.deepEqual({ ...t.k.db.prepare("SELECT tip FROM task_branches").get() }, { tip: last });
});
