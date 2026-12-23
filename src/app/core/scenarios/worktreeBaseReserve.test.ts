// 機能をまたぐ筋書き: AI の移動の予約の元のブランチ（workplaceMove）× 片付けの予約（worktrees）。片付けが先にブランチを消すので、
// 片付けるブランチを元にした組み合わせは、どちらを先に予約しても断る。元を省いていれば、片付けのあとの本体のブランチから作る
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import { setup } from "@/app/core/testing/testServer";
import { gitIn } from "@/foundation/core/testing/gitRepo";
import { forgetWorktrees } from "@/foundation/core/workplace/worktrees";
import { chatOf, liveOf, untilIdle } from "@/features/chat/core/testing";
import { allowCarry as allow, busyTurn, mainChat } from "@/features/workplaceMove/core/testing";

/** feat/done のワークツリー（main より 1 つ先）で作業中のチャット */
async function busyInWorktree() {
  const ctx = setup();
  const { api, worktreeFinisher } = ctx;
  const chatId = await mainChat(ctx);
  const git = gitIn(ctx.project.repo_path);
  const wt = (await api("POST /api/projects/:projectId/git/worktrees", { params: { projectId: ctx.project.id }, body: { branch: "feat/done" } })).body.find((w) => !w.main)!.path;
  gitIn(wt)("commit", "-q", "--allow-empty", "-m", "done");
  await api("POST /api/chats/:chatId/workplace", { params: { chatId }, body: { worktree_path: wt } });
  const { tools, release } = await busyTurn(ctx, chatId);
  const move = (args: object) => tools.move({ to: "new_worktree", branch: "feat/next", ...args }, allow);
  /** 作業を終え、片付けて移ったあとの、新しいブランチの元が本体のブランチか */
  const movedFromMain = async () => {
    release();
    await untilIdle(ctx, chatId);
    assert.equal(fs.existsSync(wt), false);
    assert.ok((await chatOf(ctx, chatId)).worktree_path?.endsWith("feat-next"));
    return git("rev-parse", "feat/next") === git("rev-parse", "main");
  };
  return { move, finish: () => worktreeFinisher.finishFromChat(chatId, undefined), reserved: async () => (await liveOf(ctx, chatId)).workplace_move, movedFromMain };
}

test("片付けを先に予約: 片付けるブランチを元にした移動は断る。元を省けば、本体のブランチから作ると伝えて、そのとおりに作る", async () => {
  const t = await busyInWorktree();
  await t.finish();
  await assert.rejects(t.move({ base_branch: "feat/done" }), /「feat\/done」のワークツリーは片付けを予約していて/);
  assert.equal(await t.reserved(), null);
  assert.match(await t.move({}), /片付けのあと、本体のブランチから作ります/);
  assert.equal(await t.movedFromMain(), true);
});

test("移動を先に予約: その元のブランチの片付けは断り、移動の予約は残す。元を省いた予約なら、本体のブランチから作ると伝えて片付ける", async () => {
  const t = await busyInWorktree();
  await t.move({ base_branch: "feat/done" });
  await assert.rejects(t.finish(), /ブランチ「feat\/done」は、予約した移動.*の元なので/);
  assert.equal((await t.reserved())?.base_ref, "refs/heads/feat/done");
  await t.move({});
  assert.match(await t.finish(), /新しいワークツリー（feat\/next）は、元のブランチを選んでいないので、片付けのあと、本体のブランチから作ります/);
  assert.equal(await t.movedFromMain(), true);
});

test("予約の元のブランチの名前を履歴で変えたら、予約も作業中の様子も新しい名前になり、そのブランチから作って移る。ほかのブランチの名前なら変えない", async () => {
  const ctx = setup();
  const { api } = ctx;
  const chatId = await mainChat(ctx);
  const git = gitIn(ctx.project.repo_path);
  git("branch", "base", git("commit-tree", "main^{tree}", "-p", "main", "-m", "base").trim());
  git("branch", "other");
  const { tools, release } = await busyTurn(ctx, chatId);
  await tools.move({ to: "new_worktree", branch: "feat/next", base_branch: "base" }, allow);
  const rename = (branch: string, name: string) => api("POST /api/projects/:projectId/git/branch-action", { params: { projectId: ctx.project.id }, body: { action: "rename_branch", branch, name } });
  const shown = async () => (await liveOf(ctx, chatId)).workplace_move;
  assert.equal((await rename("other", "other2")).status, 200);
  assert.equal((await shown())?.base_ref, "refs/heads/base");
  assert.equal((await rename("base", "renamed")).status, 200);
  assert.deepEqual([(await shown())?.base_ref, (await shown())?.label], ["refs/heads/renamed", "新しいワークツリー（feat/next、元: renamed）"]);
  // 新しい名前で守る（大文字・小文字の違いは問わない）
  await assert.rejects(ctx.moveBases.assertFree(ctx.project.repo_path, ["refs/heads/Renamed"]), /ブランチ「renamed」を元に移る予約/);
  release();
  await untilIdle(ctx, chatId);
  assert.ok((await chatOf(ctx, chatId)).worktree_path?.endsWith("feat-next"));
  assert.equal(git("rev-parse", "feat/next"), git("rev-parse", "renamed"));
});

test("変更を持っていく承認を待つ間に、元のブランチのワークツリーの片付けが予約されたら（綴りの大文字・小文字が違っていても）、予約せずに断る", async () => {
  const ctx = setup();
  const { api } = ctx;
  const chatId = await mainChat(ctx);
  const repo = ctx.project.repo_path;
  const git = gitIn(repo);
  git("config", "core.ignorecase", "true");
  const wt = (await api("POST /api/projects/:projectId/git/worktrees", { params: { projectId: ctx.project.id }, body: { branch: "feat/base" } })).body.find((w) => !w.main)!.path;
  gitIn(wt)("symbolic-ref", "HEAD", "refs/heads/feat/Base");
  forgetWorktrees(repo);
  fs.writeFileSync(path.join(repo, "a.txt"), "mine\n");
  const { tools, release } = await busyTurn(ctx, chatId);
  const reservedFolders = ctx.runner.reservedFolders.bind(ctx.runner);
  const approve = async () => {
    ctx.runner.reservedFolders = () => new Set([wt]);
    return true;
  };
  await assert.rejects(tools.move({ to: "new_worktree", branch: "feat/next", base_branch: "feat/base", carry: true }, approve), /片付けを予約していて/);
  ctx.runner.reservedFolders = reservedFolders;
  assert.equal((await liveOf(ctx, chatId)).workplace_move, null);
  release();
  await untilIdle(ctx, chatId);
});
