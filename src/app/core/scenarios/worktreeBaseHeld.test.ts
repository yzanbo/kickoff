// 機能をまたぐ筋書き: ほかのチャットが移る予約の元に選んだブランチ（workplaceMove）は、どこからも消せない（worktrees・tasks・git の履歴）。
// ワークツリーだけなら消せ、予約を取り消せばブランチも消せる
import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "vitest";
import { errorOf, setup } from "@/app/core/testing/testServer";
import type { GitBranchAction } from "@shared/git/types";
import { bareRemote, gitIn, gitRepo } from "@/foundation/core/testing/gitRepo";
import { allowCarry as allow, busyTurn, mainChat } from "@/features/workplaceMove/core/testing";
import { sendAndWait } from "@/features/chat/core/testing";
import { shaOf } from "@/foundation/core/workplace/reads";

const HELD = /ブランチ「(?:origin\/)?feat\/base」を元に移る予約をしています。予約が済むか、取り消すまで、このブランチは消せません/;

/** feat/base のワークツリーと、それ（remote ならリモートの同じ名前のもの）を元に移る予約をした作業中のチャット */
async function held({ remote = false } = {}) {
  const ctx = setup();
  const params = { projectId: ctx.project.id };
  const mover = await mainChat(ctx);
  const other = await sendAndWait(ctx, { projectId: ctx.project.id, text: "片付ける側" });
  const wt = (await ctx.api("POST /api/projects/:projectId/git/worktrees", { params, body: { branch: "feat/base" } })).body.find((w) => !w.main)!.path;
  const git = gitIn(ctx.project.repo_path);
  if (remote) {
    git("remote", "add", "origin", bareRemote(ctx.project.repo_path));
    git("push", "-q", "-u", "origin", "feat/base");
  }
  const { tools, release } = await busyTurn(ctx, mover);
  await tools.move({ to: "new_worktree", branch: "feat/next", base_branch: remote ? "origin/feat/base" : "feat/base" }, allow);
  return {
    ...ctx, params, wt, other, release,
    cancel: () => ctx.runner.cancelWorkplaceMove(mover),
    git,
    remove: (delete_branch: boolean) => ctx.api("POST /api/projects/:projectId/git/worktrees/remove", { params, body: { path: wt, delete_branch } }),
    history: (body: GitBranchAction) => ctx.api("POST /api/projects/:projectId/git/branch-action", { params, query: {}, body }),
  };
}

test("画面の「消す」: 確かめに予約したチャットの名前を出し、ブランチも消すほうは何も変えずに断る。取り消せば消せる", async () => {
  const t = await held();
  const info = async () => (await t.api("GET /api/projects/:projectId/git/worktrees/info", { params: t.params, query: { path: t.wt } })).body.moving_from;
  assert.equal(typeof (await info()), "string");
  const res = await t.remove(true);
  assert.equal(res.status, 400);
  assert.match(errorOf(res), HELD);
  assert.equal(fs.existsSync(t.wt), true);
  t.cancel();
  assert.equal(await info(), null);
  assert.equal((await t.remove(true)).status, 200);
  assert.equal(t.git("branch", "--list", "feat/base").trim(), "");
  t.release();
});

test("ワークツリーだけなら消せる。残ったブランチは、履歴の削除・タスクの片付けからも消せない", async () => {
  const t = await held();
  assert.equal((await t.remove(false)).status, 200);
  assert.equal(fs.existsSync(t.wt), false);
  const res = await t.history({ action: "delete_branch", branch: "feat/base", force: true, remote: false });
  assert.equal(res.status, 400);
  assert.match(errorOf(res), HELD);
  const seenTip = await shaOf(t.project.repo_path, "refs/heads/feat/base");
  assert.equal(typeof (await t.worktreeRemoval.movingFrom(t.project, "feat/base")), "string");
  await assert.rejects(t.worktreeRemoval.removeBranch(t.project, "feat/base", { seenTip, windowId: null }), HELD);
  assert.notEqual(t.git("branch", "--list", "feat/base").trim(), "");
  t.cancel();
  assert.equal((await t.history({ action: "delete_branch", branch: "feat/base", force: true, remote: false })).status, 200);
  t.release();
});

test("リモートのブランチが元なら、履歴の「リモートのブランチの削除」も、手元と一緒に消す削除も、何も消さずに断る。手元だけなら消せる", async () => {
  const t = await held({ remote: true });
  assert.equal((await t.remove(false)).status, 200);
  const refs = () => t.git("for-each-ref", "--format=%(refname)", "refs/heads/feat", "refs/remotes/origin/feat").trim().split("\n");
  const all = ["refs/heads/feat/base", "refs/remotes/origin/feat/base"];
  for (const body of [{ action: "delete_remote_branch", remote_branch: "origin/feat/base" }, { action: "delete_branch", branch: "feat/base", force: true, remote: true }] satisfies GitBranchAction[]) {
    const res = await t.history(body);
    assert.equal(res.status, 400);
    assert.match(errorOf(res), HELD);
    assert.deepEqual(refs(), all);
  }
  assert.equal((await t.history({ action: "delete_branch", branch: "feat/base", force: true, remote: false })).status, 200);
  assert.deepEqual(refs(), all.slice(1));
  t.cancel();
  assert.equal((await t.history({ action: "delete_remote_branch", remote_branch: "origin/feat/base" })).status, 200);
  t.release();
});

test("AI の片付け: 本体のチャットからのその場の片付けも、ワークツリーのチャットの片付けの予約も断る", async () => {
  const t = await held();
  await assert.rejects(t.worktreeFinisher.finishFromChat(t.other, "feat/base"), HELD);
  await t.api("POST /api/chats/:chatId/workplace", { params: { chatId: t.other }, body: { worktree_path: t.wt } });
  await assert.rejects(t.worktreeFinisher.finishFromChat(t.other, undefined), HELD);
  assert.equal(t.runner.hasTurnEnd(t.other, "finish_worktree"), false);
  assert.equal(fs.existsSync(t.wt), true);
  t.cancel();
  assert.match(await t.worktreeFinisher.finishFromChat(t.other, undefined), /予約しました/);
  t.release();
});

test("ほかのリポジトリの同じ名前のブランチは、予約と関わりなく消せる", async () => {
  const t = await held();
  const { dir, git } = gitRepo({ files: { "a.txt": "a\n" } });
  git("branch", "feat/base");
  await t.moveBases.assertFree(dir, ["refs/heads/feat/base"]);
  await assert.rejects(t.moveBases.assertFree(t.project.repo_path, ["refs/heads/feat/base"]), HELD);
  t.cancel();
  t.release();
});
