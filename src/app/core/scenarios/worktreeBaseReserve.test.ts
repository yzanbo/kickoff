// 機能をまたぐ筋書き: AI の移動の予約の元のブランチ（workplaceMove）× 片付けの予約（worktrees）。片付けが先にブランチを消すので、
// 片付けるブランチを元にした組み合わせは、どちらを先に予約しても断る。元を省いていれば、片付けのあとの本体のブランチから作る
import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "vitest";
import { setup } from "@/app/core/testing/testServer";
import { gitIn } from "@/foundation/core/testing/gitRepo";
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
