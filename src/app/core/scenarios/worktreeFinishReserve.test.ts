// 機能をまたぐ筋書き: AI の片付けの予約（worktrees × chat の作業の終わりの予約）が、GitHub の答えを待つ間の予約し直しと、ほかの後片付けとの重なりでも正しく進む
import assert from "node:assert/strict";
import { test } from "vitest";
import { setup, until } from "@/app/core/testing/testServer";
import { chatOf, sendAndWait } from "@/features/chat/core/testing";
import { bareRemote, gitIn, gitRepo } from "@/foundation/core/testing/gitRepo";

/** origin へプッシュして PR をマージした、ワークツリーのチャット */
async function mergedChat() {
  const ctx = setup();
  const { git } = gitRepo({ dir: ctx.project.repo_path, files: { "a.txt": "a\n" } });
  const remote = bareRemote();
  git("remote", "add", "origin", remote);
  const chatId = await sendAndWait(ctx, { projectId: ctx.project.id, text: "並行で", body: { new_worktree_branch: "feat/r" } });
  const wt = (await chatOf(ctx, chatId)).worktree_path!;
  gitIn(wt)("commit", "-q", "--allow-empty", "-m", "r");
  gitIn(wt)("push", "-q", "-u", "origin", "feat/r");
  const tip = gitIn(wt)("rev-parse", "HEAD").trim();
  ctx.prFake.merged["feat/r"] = { number: 5, url: "u", head_sha: tip };
  const onRemote = () => gitIn(remote)("branch", "--list", "feat/r").trim() !== "";
  const finished = () => until(() => ctx.store.chats.get(chatId)?.worktree_path === null && ctx.worktreeCleanups.count() === 0);
  return { ...ctx, chatId, tip, onRemote, finished };
}

test("GitHub の答えを待つ間に、GitHub 側を残す頼みで予約し直したら、前の頼みのまま GitHub 側を消さない", async () => {
  const t = await mergedChat();
  const answer = Promise.withResolvers<void>();
  let asked = 0;
  t.prFake.onRemoteCheck = () => {
    asked++;
    return answer.promise;
  };
  await t.worktreeFinisher.finishFromChat(t.chatId, undefined, true);
  await until(() => asked === 1);
  await t.worktreeFinisher.finishFromChat(t.chatId, undefined, false);
  answer.resolve();
  await t.finished();
  assert.equal(t.onRemote(), true);
});

test("GitHub 側の同じブランチを片付けている途中なら待ち、その後片付けが終わったら、チャットの作業を待たずに続ける", async () => {
  const t = await mergedChat();
  const go = Promise.withResolvers<void>();
  let asked = 0;
  // 1 回目は先に始めた後片付け。予約の確かめは、すぐ答える
  t.prFake.onRemoteCheck = () => (++asked === 1 ? go.promise : Promise.resolve());
  await t.worktreeRemoval.removeRemote(t.project, { target: { remote: "origin", branch: "feat/r" }, seen_tip: t.tip }, null);
  await until(() => asked === 1);
  const tried: string[] = [];
  const reserve = t.runner.reserveAtTurnEnd.bind(t.runner);
  t.runner.reserveAtTurnEnd = (id, task) => reserve(id, { ...task, run: async (ctx) => (tried.push(await task.run(ctx)), tried.at(-1) as "done" | "wait") });
  await t.worktreeFinisher.finishFromChat(t.chatId, undefined, true);
  await until(() => tried.length === 1);
  assert.deepEqual([tried, t.runner.hasTurnEnd(t.chatId)], [["wait"], true]);
  go.resolve();
  await t.finished();
  assert.deepEqual([tried.at(-1), t.onRemote()], ["done", false]);
});

test("終了に入ったら、後片付けが済んでも、重なって待っていた片付けの予約を始めない", async () => {
  const t = await mergedChat();
  const go = Promise.withResolvers<void>();
  let asked = 0;
  t.prFake.onRemoteCheck = () => (++asked === 1 ? go.promise : Promise.resolve());
  await t.worktreeRemoval.removeRemote(t.project, { target: { remote: "origin", branch: "feat/r" }, seen_tip: t.tip }, null);
  await until(() => asked === 1);
  const tried: string[] = [];
  let started = 0;
  const reserve = t.runner.reserveAtTurnEnd.bind(t.runner);
  t.runner.reserveAtTurnEnd = (id, task) => reserve(id, { ...task, run: async (ctx) => (started++, tried.push(await task.run(ctx)), tried.at(-1) as "done" | "wait") });
  await t.worktreeFinisher.finishFromChat(t.chatId, undefined, true);
  await until(() => tried.length === 1);
  // 終わるときに待つ裏の仕事（serve.ts の close と同じ呼び方）
  const settled = Promise.all(t.assembled.features.map((f) => f.lingering?.settle()));
  go.resolve();
  await settled;
  // 片付けの本体は git を動かすので、始まっていないことは、しばらく置いて予約が残っているかで見る
  t.runner.retryTurnEnds();
  for (let i = 0; i < 50; i++) await new Promise((done) => setImmediate(done));
  assert.deepEqual([tried, started, t.runner.hasTurnEnd(t.chatId)], [["wait"], 1, true]);
});
