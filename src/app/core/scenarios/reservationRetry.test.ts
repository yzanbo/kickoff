// 機能をまたぐ筋書き: 片付けに失敗した予約の［やり直す］（chat × workplaceMove × worktrees）。本物の Git で確かめる
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import { errorOf, setup, until } from "@/app/core/testing/testServer";
import { eventsOf, untilPlaced } from "@/features/chat/core/testing";
import { newReservation } from "@shared/chat/reservation";
import { gitIn, gitRepo } from "@/foundation/core/testing/gitRepo";
import { planReservedMove } from "@/features/workplaceMove/core/reserved/plan";
import { releaseCutOff } from "@/foundation/core/workplace/cutOff";
import { worktreePathFor } from "@/foundation/core/workplace/worktrees";

const SLOW = 20_000;

test("もうあるブランチの作りかけに手が入っていれば、［やり直す］は始めずに止まり、場所を出す。別の名前にすれば、そこで始まる", async () => {
  const t = setup({ features: ["workplaceMove", "terminal", "worktrees", "childChats"] });
  const repo = t.project.repo_path;
  gitRepo({ dir: repo, files: { "a.txt": "a\n", "b.txt": "b\n" } });
  const git = gitIn(repo);
  git("branch", "feat/old");
  // 取り出したところで、利用者がワークツリーをロックする（片付けに失敗させる）。取りやめるまで待つ
  const hook = path.join(repo, ".git", "hooks", "post-checkout");
  const go = path.join(repo, ".git", "go");
  fs.mkdirSync(path.dirname(hook), { recursive: true });
  fs.writeFileSync(hook, `#!/bin/sh\ngit worktree lock --reason x .\nuntil [ -e '${go}' ]; do sleep 0.05; done\n`, { mode: 0o755 });
  const { body: chat } = await t.api("POST /api/projects/:projectId/chats", { params: { projectId: t.project.id }, body: { text: "直して", new_worktree_branch: "feat/old" } });
  const row = () => t.runner.reservationOf(chat.id);
  const folder = await worktreePathFor(repo, "feat/old");
  await until(() => /locked x/.test(git("worktree", "list", "--porcelain")), SLOW);
  t.runner.cancelReservation(chat.id, row()!.id);
  fs.writeFileSync(go, "");
  await until(() => row()?.move.cleanup_failed === true, SLOW);

  fs.rmSync(hook);
  git("worktree", "unlock", folder);
  fs.writeFileSync(path.join(folder, "a.txt"), "直した\n");
  fs.rmSync(path.join(folder, "b.txt"));
  await t.runner.startReservation(chat.id, row()!.id);
  await until(() => row()?.move.wait === "failed" && !t.runner.isBusy(chat.id), SLOW);
  const { error, fix, work } = row()!.move;
  assert.deepEqual([error?.includes(folder), /足りないファイルがあるかもしれません/.test(error ?? ""), fix, work !== null], [true, true, "name", true], error ?? "");
  assert.deepEqual([t.provider.prompts, t.store.chats.get(chat.id)?.worktree_path], [[], null]);
  assert.deepEqual([fs.readFileSync(path.join(folder, "a.txt"), "utf8"), fs.existsSync(path.join(folder, "b.txt"))], ["直した\n", false]);

  // 同じ名前を選び直しても、手の入った作りかけを「もうあるワークツリー」として使わない
  await t.runner.startReservation(chat.id, row()!.id, { fix: { to: { kind: "new", branch: "feat/old", base: { kind: "checkout" } }, carry: false } });
  await until(() => row()?.move.wait === "failed" && !t.runner.isBusy(chat.id), SLOW);
  assert.deepEqual([row()?.move.to.kind, row()?.move.fix, t.provider.prompts], ["new", "name", []]);

  await t.runner.startReservation(chat.id, row()!.id, { fix: { to: { kind: "new", branch: "feat/new", base: null }, carry: false } });
  assert.equal(await untilPlaced(t, chat.id), await worktreePathFor(repo, "feat/new"));
  assert.deepEqual(t.provider.prompts, ["直して"]);
  const notices = (await eventsOf(t, chat.id, { types: ["notice"] })).flatMap((e) => (e.type === "notice" ? [e.data.message] : []));
  assert.equal(notices.filter((m) => /「feat\/old」.*残しました/.test(m)).length, 1);
});

test("片付けられずに残った作りかけは、欠けたファイルが戻るまで、どの道からも使い始めない。フォルダを手で消せば、同じ名前の［やり直す］で始まる", async () => {
  const t = setup({ features: ["workplaceMove", "terminal", "worktrees", "childChats"] });
  const repo = t.project.repo_path;
  gitRepo({ dir: repo, files: { "a.txt": "a\n", "b.txt": "b\n" } });
  const git = gitIn(repo);
  git("branch", "feat/old");
  const folder = await worktreePathFor(repo, "feat/old");
  // 消している途中で切れたものを、手が入っていたので残したところ
  git("worktree", "add", "-q", folder, "feat/old");
  git("worktree", "lock", "--reason", "kickoff-removing", folder);
  fs.rmSync(path.join(folder, "b.txt"));
  await releaseCutOff(repo, folder, { adding: false });

  const params = { projectId: t.project.id };
  const lacking = /「feat\/old」のワークツリーは.*足りないファイルがあります/;
  for (const where of [{ worktree_path: folder }, { new_worktree_branch: "feat/old" }]) {
    const res = await t.api("POST /api/projects/:projectId/chats", { params, body: { text: "直して", ...where } });
    assert.deepEqual([res.status >= 400, lacking.test(errorOf(res) ?? "")], [true, true], errorOf(res));
  }
  const { body: chat } = await t.api("POST /api/projects/:projectId/chats", { params, body: { text: "本体で" } });
  await until(() => !t.runner.isBusy(chat.id), SLOW);
  await assert.rejects(t.runner.planMove(t.store.chats.get(chat.id)!, t.project, { to: { kind: "existing", path: folder }, carry: false }), lacking);

  gitIn(folder)("restore", "b.txt");
  const res = await t.api("POST /api/projects/:projectId/chats", { params, body: { text: "続き", worktree_path: folder } });
  assert.deepEqual([res.status, res.body.worktree_path], [201, folder]);
});

test("止まった［やり直す］の案内のあと、フォルダを手で消してから押せば、同じ名前で始まる", async () => {
  const t = setup({ features: ["workplaceMove", "terminal", "worktrees", "childChats"] });
  const repo = t.project.repo_path;
  gitRepo({ dir: repo, files: { "a.txt": "a\n" } });
  // 作り終えたあとで失敗させる（用意の途中の作りかけが残り、片付けも失敗する）
  const hook = path.join(repo, ".git", "hooks", "post-checkout");
  fs.mkdirSync(path.dirname(hook), { recursive: true });
  fs.writeFileSync(hook, "#!/bin/sh\ngit worktree lock --reason x .\nexit 1\n", { mode: 0o755 });
  const { body: chat } = await t.api("POST /api/projects/:projectId/chats", { params: { projectId: t.project.id }, body: { text: "直して", new_worktree_branch: "feat/new" } });
  const row = () => t.runner.reservationOf(chat.id);
  const stopped = () => row()?.move.wait === "failed" && !t.runner.isBusy(chat.id);
  await until(stopped, SLOW);
  const folder = await worktreePathFor(repo, "feat/new");
  fs.rmSync(hook);
  gitIn(repo)("worktree", "unlock", folder);
  fs.writeFileSync(path.join(folder, "a.txt"), "直した\n");
  await t.runner.startReservation(chat.id, row()!.id);
  await until(() => stopped() && /予約をやめてから片付けるか/.test(row()?.move.error ?? ""), SLOW);
  fs.rmSync(folder, { recursive: true });
  await t.runner.startReservation(chat.id, row()!.id);
  assert.equal(await untilPlaced(t, chat.id), folder);
  assert.deepEqual([t.provider.prompts, fs.readFileSync(path.join(folder, "a.txt"), "utf8")], [["直して"], "a\n"]);
});

test("取り出しのフックが 128 で失敗しても、作りかけは［やめる］で片付き、同じ名前で始め直せる", async () => {
  const t = setup({ features: ["workplaceMove", "terminal", "worktrees", "childChats"] });
  const repo = t.project.repo_path;
  gitRepo({ dir: repo, files: { "a.txt": "a\n" } });
  const git = gitIn(repo);
  const hook = path.join(repo, ".git", "hooks", "post-checkout");
  fs.mkdirSync(path.dirname(hook), { recursive: true });
  fs.writeFileSync(hook, "#!/bin/sh\nexit 128\n", { mode: 0o755 });
  const start = () => t.api("POST /api/projects/:projectId/chats", { params: { projectId: t.project.id }, body: { text: "直して", new_worktree_branch: "feat/new" } });
  const { body: chat } = await start();
  const row = () => t.runner.reservationOf(chat.id);
  await until(() => row()?.move.wait === "failed" && !t.runner.isBusy(chat.id), SLOW);
  assert.deepEqual([git("branch", "--list", "feat/new"), fs.existsSync(await worktreePathFor(repo, "feat/new"))], ["", false], row()?.move.error ?? "");
  fs.rmSync(hook);
  await t.runner.startReservation(chat.id, row()!.id);
  assert.equal(await untilPlaced(t, chat.id), await worktreePathFor(repo, "feat/new"));
});

test("フォルダを消したワークツリーの記録が置き場所にあれば、予約を受ける前に断り、履歴の画面で片付ければ始められる。自分の作りかけの記録なら、［やり直す］は断らない", async () => {
  const t = setup({ features: ["workplaceMove", "terminal", "worktrees", "childChats"] });
  const repo = t.project.repo_path;
  gitRepo({ dir: repo, files: { "a.txt": "a\n" } });
  const git = gitIn(repo);
  git("branch", "feat/old");
  const params = { projectId: t.project.id };
  for (const branch of ["feat/new", "feat/old"]) {
    const folder = await worktreePathFor(repo, branch);
    git("worktree", "add", "-q", "-b", `other-${path.basename(folder)}`, folder);
    fs.rmSync(folder, { recursive: true });
    const start = () => t.api("POST /api/projects/:projectId/chats", { params, body: { text: "直して", new_worktree_branch: branch } });
    const refused = await start();
    assert.deepEqual([refused.status >= 400, /記録がありますが、フォルダが見つかりません/.test(errorOf(refused) ?? ""), t.store.chats.list().length], [true, true, branch === "feat/new" ? 0 : 1], errorOf(refused));

    const base = branch === "feat/old" ? ({ kind: "checkout" } as const) : null;
    const work = { branch, folder, how: base ? "checked_out" : "branched", sha: null, ready: true, mark: null, carry: null };
    const to = { kind: "new" as const, branch, base };
    const retry = newReservation({ to: { ...to, path: folder, label: branch }, from: null, carry: false, new_chat: true, move_only: false });
    const plan = await planReservedMove({ reservedFolders: () => new Set(), now: () => 0 }, t.project, null, { to, carry: false }, { ...retry, work });
    assert.equal(plan.to.path, folder);

    const removed = await t.api("POST /api/projects/:projectId/git/worktrees/remove", { params, body: { path: folder, delete_branch: false } });
    assert.ok(removed.status < 300, errorOf(removed));
    const { body: chat } = await start();
    assert.equal(await untilPlaced(t, chat.id), folder);
  }
});

test("もうあるブランチを取り出す新しいチャット: ロックした記録だけが残っていたら直し方を、置き場所に別のフォルダがあればそのことを、予約を受ける前に伝える", async () => {
  const t = setup({ features: ["workplaceMove", "terminal", "worktrees", "childChats"] });
  const repo = t.project.repo_path;
  gitRepo({ dir: repo, files: { "a.txt": "a\n" } });
  const git = gitIn(repo);
  const folder = await worktreePathFor(repo, "feat/old");
  git("worktree", "add", "-q", "-b", "feat/old", folder);
  git("worktree", "lock", folder);
  fs.rmSync(folder, { recursive: true });
  const start = async () => errorOf(await t.api("POST /api/projects/:projectId/chats", { params: { projectId: t.project.id }, body: { text: "直して", new_worktree_branch: "feat/old" } })) ?? "";
  assert.match(await start(), /「feat\/old」のワークツリーの記録がありますが、フォルダが見つかりません.*worktree repair.*履歴の画面/);
  fs.mkdirSync(folder);
  assert.match(await start(), /ワークツリーを置くフォルダに、Git のワークツリーでないものがあります/);
  assert.equal(t.store.chats.list().length, 0);
});

test("もうあるブランチの予約をやり直すとき、用意の済んだワークツリーはそのまま使い、用意の途中のものは作り直す", async () => {
  const t = setup({ features: ["workplaceMove", "terminal", "worktrees", "childChats"] });
  const repo = t.project.repo_path;
  gitRepo({ dir: repo, files: { "a.txt": "a\n" } });
  const branch = "feat/old";
  const folder = await worktreePathFor(repo, branch);
  gitIn(repo)("worktree", "add", "-q", "-b", branch, folder);
  const to = { kind: "new" as const, branch, base: { kind: "checkout" as const } };
  const retry = newReservation({ to: { ...to, path: folder, label: branch }, from: null, carry: false, new_chat: true, move_only: false });
  const planned = async (ready: boolean) => {
    const work = { branch, folder, how: "checked_out" as const, sha: null, ready, mark: null, carry: null };
    return (await planReservedMove({ reservedFolders: () => new Set(), now: () => 0 }, t.project, null, { to, carry: false }, { ...retry, work })).to;
  };
  assert.deepEqual([(await planned(true)).kind, (await planned(false)).kind, (await planned(true)).path], ["existing", "new", folder]);
});
