// AI が新しいワークツリーへ移す予約の、元のブランチ（base_branch）: 名前で選ぶ・移すときのいちばん新しいコミットから作る・見つからなければ断る
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import { setup } from "@/app/core/testing/testServer";
import { gitIn } from "@/foundation/core/testing/gitRepo";
import { worktreePathFor } from "@/foundation/core/workplace/worktrees";
import { chatOf, eventsOf, liveOf, noticesOf, untilIdle } from "@/features/chat/core/testing";
import { allowCarry as allow, busyTurn, continuations, duringMove, mainChat } from "@/features/workplaceMove/core/testing";

/** 本体（main）で作業中のチャットと、1 つ先へ進んだ base ブランチ */
async function busyChat() {
  const ctx = setup({ features: ["workplaceMove", "worktrees"] });
  const chatId = await mainChat(ctx);
  const dir = ctx.project.repo_path;
  const git = gitIn(dir);
  const advance = (file: string) => {
    git("checkout", "-q", "base");
    fs.writeFileSync(path.join(dir, file), "base\n");
    git("add", "-A");
    git("commit", "-q", "-m", file);
    git("checkout", "-q", "main");
  };
  git("branch", "base");
  advance("b.txt");
  const { tools, release } = await busyTurn(ctx, chatId);
  const finish = async () => {
    release();
    await untilIdle(ctx, chatId, 15_000);
    return (await chatOf(ctx, chatId)).worktree_path;
  };
  return { ctx, chatId, git, advance, tools, finish };
}

test("選んだ元の、移すときのいちばん新しいコミットから作る。元の名前を、予約の様子・承認・返事に出す", async () => {
  const { ctx, chatId, git, advance, tools, finish } = await busyChat();
  fs.writeFileSync(path.join(ctx.project.repo_path, "a.txt"), "mine\n");
  const answer = await tools.move({ to: "new_worktree", branch: "feat/ai", base_branch: "base", carry: true }, allow);
  assert.match(answer, /新しいワークツリー（feat\/ai、元: base）へ移します/);
  assert.match(answer, /移すときのいちばん新しいコミットから作ります/);
  assert.deepEqual((await liveOf(ctx, chatId)).workplace_move, { label: "新しいワークツリー（feat/ai、元: base）", new_branch: "feat/ai", base_ref: "refs/heads/base", carry: true, continuation: false });
  // 予約のあとに進んだ分も入る（本体の書きかけは、いったん戻してから進める）
  fs.writeFileSync(path.join(ctx.project.repo_path, "a.txt"), "a\n");
  advance("c.txt");
  fs.writeFileSync(path.join(ctx.project.repo_path, "a.txt"), "mine\n");
  const wt = await finish();
  assert.ok(wt);
  assert.equal(git("rev-parse", "feat/ai"), git("rev-parse", "base"));
  assert.deepEqual([fs.existsSync(path.join(wt, "c.txt")), fs.readFileSync(path.join(wt, "a.txt"), "utf8")], [true, "mine\n"]);
});

test("元を省けば、省いたまま予約し、移すときの作業場所のブランチから作る。見つからない名前・新しいワークツリーでない移動の元は、前の予約を残して断る", async () => {
  const { ctx, chatId, git, tools, finish } = await busyChat();
  assert.match(await tools.move({ to: "new_worktree", branch: "feat/plain" }, allow), /このチャットの作業場所のブランチから作ります/);
  await assert.rejects(tools.move({ to: "new_worktree", branch: "feat/x", base_branch: "bas" }, allow), /「bas」が見つかりません。選べるブランチ（新しい順）: base、main/);
  await assert.rejects(tools.move({ to: "main", base_branch: "base" }, allow), /新しいワークツリー（to: new_worktree）へ移すときだけ/);
  assert.equal((await liveOf(ctx, chatId)).workplace_move?.new_branch, "feat/plain");
  // 予約のあとのコミットも入る
  const before = git("rev-parse", "main");
  git("commit", "-q", "--allow-empty", "-m", "予約のあと");
  assert.ok(await finish());
  assert.notEqual(git("rev-parse", "main"), before);
  assert.equal(git("rev-parse", "feat/plain"), git("rev-parse", "main"));
});

test("ブランチから外れた作業場所で元を省けば、そのコミットから作る", async () => {
  const { git, tools, finish } = await busyChat();
  git("checkout", "-q", "--detach", "base");
  await tools.move({ to: "new_worktree", branch: "feat/detached" }, allow);
  assert.ok(await finish());
  assert.equal(git("rev-parse", "feat/detached"), git("rev-parse", "base"));
});

test("予約のあとで元のブランチがなくなったら、ほかの元で代わりに作らず、移さずに知らせる", async () => {
  const { ctx, chatId, git, tools, finish } = await busyChat();
  await tools.move({ to: "new_worktree", branch: "feat/lost", base_branch: "base", continuation: "続き" }, allow);
  git("branch", "-D", "base");
  assert.equal(await finish(), null);
  assert.ok((await noticesOf(ctx, chatId)).some((m) => /元のブランチ「base」が見つかりません/.test(m)));
  assert.equal(git("branch", "--list", "feat/lost").trim(), "");
});

test("確かめたあとで、ほかのチャットが同じ名前のワークツリーを作っていたら、移さずに知らせ、そのワークツリーと変更には触らない", async () => {
  const { ctx, chatId, git, tools, finish } = await busyChat();
  const mine = path.join(ctx.project.repo_path, "a.txt");
  fs.writeFileSync(mine, "mine\n");
  const creator = ctx.k.workplace.creator();
  let theirs = "";
  ctx.k.workplace.provideCreator({
    ...creator,
    createWorktree: async (target, branch, origin) => {
      theirs = (await creator.createWorktree(target, branch, { ...origin, onlyNew: false })).folder;
      fs.writeFileSync(path.join(theirs, "b.txt"), "ほかのチャットの作業\n");
      return creator.createWorktree(target, branch, origin);
    },
  });
  await tools.move({ to: "new_worktree", branch: "feat/same", base_branch: "base", carry: true }, allow);
  assert.equal(await finish(), null);
  assert.ok((await noticesOf(ctx, chatId)).some((m) => /同じ名前のブランチ「feat\/same」がもうあります/.test(m)));
  assert.deepEqual([fs.readFileSync(path.join(theirs, "b.txt"), "utf8"), fs.readFileSync(mine, "utf8")], ["ほかのチャットの作業\n", "mine\n"]);
  assert.notEqual(git("branch", "--list", "feat/same").trim(), "");
});

test("用意の間に取り消し、持っていこうとした変更を元の場所へ戻せないときは、退避を残して会話で知らせる", async () => {
  const { ctx, chatId, git, tools, finish } = await busyChat();
  const file = path.join(ctx.project.repo_path, "a.txt");
  fs.writeFileSync(file, "mine\n");
  duringMove(ctx, {
    committing: (id) => {
      fs.writeFileSync(file, "ほかのチャットの変更\n");
      ctx.runner.cancelWorkplaceMove(id);
    },
  });
  await tools.move({ to: "new_worktree", branch: "feat/ai", base_branch: "base", carry: true }, allow);
  assert.equal(await finish(), null);
  assert.equal(fs.readFileSync(file, "utf8"), "ほかのチャットの変更\n");
  assert.equal(git("show", "stash@{0}:a.txt"), "mine\n");
  assert.equal((await noticesOf(ctx, chatId)).filter((m) => /元の場所へ戻せませんでした[\s\S]*a\.txt/.test(m)).length, 1);
});

test("用意の間に取り消し、作ったワークツリーを消せなかったら、残ったものの場所を会話で知らせる（AI の移動には、もう一度片付ける機会がない）", async () => {
  const { ctx, chatId, git, tools, finish } = await busyChat();
  const folder = await worktreePathFor(ctx.project.repo_path, "feat/ai");
  duringMove(ctx, {
    committing: (id) => {
      git("worktree", "lock", "--reason", "使う", folder);
      ctx.runner.cancelWorkplaceMove(id);
    },
  });
  await tools.move({ to: "new_worktree", branch: "feat/ai", base_branch: "base" }, allow);
  assert.equal(await finish(), null);
  assert.ok(fs.existsSync(folder));
  assert.equal((await noticesOf(ctx, chatId)).filter((m) => m.includes("消せませんでした") && m.includes(`残っているかもしれません: ${folder}`)).length, 1);
});

test("リモートのブランチを元に予約したあと、GitHub 側で消えていたら、予約したときのコミットから作って移り、そのことを区切りに残して続きの指示を送る", async () => {
  const { ctx, chatId, git, tools, finish } = await busyChat();
  git("update-ref", "refs/remotes/origin/x", "base");
  const reserved = git("rev-parse", "base");
  await tools.move({ to: "new_worktree", branch: "feat/gone", base_branch: "origin/x", continuation: "続き" }, allow);
  // git fetch --prune が、手元の控えを消した
  git("update-ref", "-d", "refs/remotes/origin/x");
  const wt = await finish();
  assert.ok(wt);
  assert.equal(git("rev-parse", "feat/gone"), reserved);
  const moved = (await eventsOf(ctx, chatId)).findLast((e) => e.type === "workplace_moved");
  assert.equal(moved?.type === "workplace_moved" && moved.data.base_gone, "origin/x");
  assert.deepEqual(await continuations(ctx, chatId), ["続き"]);
});

test("リモートのブランチが残っていれば、移すときのいちばん新しいコミットから作る（消えたとは書かない）", async () => {
  const { ctx, chatId, git, tools, finish } = await busyChat();
  git("update-ref", "refs/remotes/origin/x", "main");
  await tools.move({ to: "new_worktree", branch: "feat/fresh", base_branch: "origin/x" }, allow);
  git("update-ref", "refs/remotes/origin/x", "base");
  assert.ok(await finish());
  assert.equal(git("rev-parse", "feat/fresh"), git("rev-parse", "base"));
  const moved = (await eventsOf(ctx, chatId)).findLast((e) => e.type === "workplace_moved");
  assert.equal(moved?.type === "workplace_moved" && moved.data.base_gone, undefined);
});

test("変更を持っていく承認を待つ間に元のブランチが消えたら、予約せずに断る", async () => {
  const { ctx, chatId, git, tools } = await busyChat();
  fs.writeFileSync(path.join(ctx.project.repo_path, "a.txt"), "mine\n");
  const answer = async () => {
    git("branch", "-D", "base");
    return true;
  };
  await assert.rejects(tools.move({ to: "new_worktree", branch: "feat/late", base_branch: "base", carry: true }, answer), /元のブランチ「base」が見つかりません/);
  assert.equal((await liveOf(ctx, chatId)).workplace_move, null);
});

test("移す用意の間に、履歴で元のブランチの名前を変えても、新しい名前のブランチから作って移る", async () => {
  const { ctx, chatId, git, tools, finish } = await busyChat();
  let prepared = 0;
  duringMove(ctx, {
    checking: () => {
      if (prepared++ > 0) return;
      git("branch", "-m", "base", "renamed");
      ctx.runner.renameReservedBase(chatId, "refs/heads/base", "refs/heads/renamed");
    },
  });
  await tools.move({ to: "new_worktree", branch: "feat/renamed", base_branch: "base", continuation: "続き" }, allow);
  assert.ok(await finish());
  assert.equal(git("rev-parse", "feat/renamed"), git("rev-parse", "renamed"));
  assert.deepEqual(await continuations(ctx, chatId), ["続き"]);
});

test("リモートのブランチを元に予約したら、そのコミットを専用の参照で指しておく（消えたあとの Git の掃除でなくならないように）。手元のブランチなら指さない", async () => {
  const { git, tools } = await busyChat();
  const kept = () => git("for-each-ref", "--format=%(objectname)", "refs/kickoff/move-base/");
  await tools.move({ to: "new_worktree", branch: "feat/local", base_branch: "base" }, allow);
  assert.equal(kept(), "");
  git("update-ref", "refs/remotes/origin/x", "base");
  await tools.move({ to: "new_worktree", branch: "feat/remote", base_branch: "origin/x" }, allow);
  assert.equal(kept(), git("rev-parse", "base"));
});
