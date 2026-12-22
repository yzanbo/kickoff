// 機能をまたぐ筋書き: タスクの片付け（tasks が、chat の片付け中の印と worktrees の消す手順を使う）× 本物のワークツリー。
// 見せたものから増えていたら何も消さない・一部だけ失敗しても残りは続ける・印はどう終わっても外れる
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import { CLOSING_RUNNING_NOTE, type ClosingBody, type ClosingItem, type ClosingOutcome, type ClosingPick, type ClosingPlan } from "@shared/tasks/closing";
import type { TaskDetail, TaskPatch } from "@shared/tasks/types";
import { setup, until } from "@/app/core/testing/testServer";
import { chatOf, sendAndWait } from "@/features/chat/core/testing";
import { gitIn, gitRepo } from "@/foundation/core/testing/gitRepo";

type Ctx = ReturnType<typeof setup>;

const pickOf = (item: ClosingItem, patch: Partial<ClosingPick> = {}): ClosingPick => ({
  kind: "worktree",
  path: item.path,
  branch: item.branch,
  delete_branch: true,
  seen: item.loss,
  down_volumes: false,
  drop_db_connections: false,
  close_terminals: false,
  ...patch,
});

/** 実装中のタスクを作り、片付けの操作を返す関数（番号は作った順） */
async function tasksIn(ctx: Ctx) {
  const projectId = ctx.project.id;
  gitRepo({ dir: ctx.project.repo_path, files: { "a.txt": "a\n" } });
  const task = async (number: number, chatIds: number[]) => {
    const params = { projectId, number };
    const patch = (body: TaskPatch) => ctx.api("PATCH /api/projects/:projectId/tasks/:number", { params, body });
    const link = (chatId: number) => ctx.api("POST /api/projects/:projectId/tasks/:number/chats", { params, body: { chat_id: chatId } });
    assert.equal((await ctx.api("POST /api/projects/:projectId/tasks", { params: { projectId }, body: { name: `片付け ${number}` } })).status, 201);
    assert.equal((await patch({ state: "impl_review_waiting", via: "menu" })).status, 200);
    for (const id of chatIds) assert.equal((await link(id)).status, 201);
    return {
      patch,
      link,
      plan: async () => (await ctx.api("GET /api/projects/:projectId/tasks/:number/cleanup", { params })).body as ClosingPlan,
      state: async () => ((await ctx.api("GET /api/projects/:projectId/tasks/:number", { params })).body as TaskDetail).task.state,
      close: async (body: Partial<ClosingBody>) => {
        const res = await ctx.api("POST /api/projects/:projectId/tasks/:number/cleanup", { params, body: { to: "done", archive_chats: false, picks: [], window_id: null, ...body } });
        return { status: res.status, body: res.body as unknown, outcome: res.body as ClosingOutcome };
      },
    };
  };
  const chatIn = async (branch: string, text = "並行で") => {
    const id = await sendAndWait(ctx, { projectId, text, body: { new_worktree_branch: branch } });
    return { id, wt: (await chatOf(ctx, id)).worktree_path! };
  };
  const branches = () => gitIn(ctx.project.repo_path)("for-each-ref", "--format=%(refname:short)", "refs/heads").trim().split("\n");
  return { task, chatIn, branches };
}

const queue = (ctx: Ctx, chatId: number) => ctx.runner.message(chatId, { text: "あとで", when: "later", hold: true });

test("完了にする: 選んだワークツリーとブランチを消し、チャットをしまってから完了にする。止めていない送信待ちは、止めて残す", async () => {
  const ctx = setup();
  const { task, chatIn, branches } = await tasksIn(ctx);
  const [both, folder, kept] = [await chatIn("feat/both"), await chatIn("feat/folder"), await chatIn("feat/kept")];
  const t = await task(1, [both.id, folder.id, kept.id]);
  await queue(ctx, both.id);
  const plan = await t.plan();
  assert.deepEqual([plan.chats, plan.pinned, plan.working, plan.waiting, plan.items.map((i) => i.branch).sort()], [3, 0, [], 1, ["feat/both", "feat/folder", "feat/kept"]]);
  const item = (branch: string) => plan.items.find((i) => i.branch === branch)!;
  const { status, outcome } = await t.close({ archive_chats: true, picks: [pickOf(item("feat/both")), pickOf(item("feat/folder"), { delete_branch: false })] });
  assert.deepEqual([status, outcome.kind, await t.state()], [200, "finished", "done"], JSON.stringify(outcome));
  assert.deepEqual([both.wt, folder.wt, kept.wt].map((dir) => fs.existsSync(dir)), [false, false, true]);
  assert.deepEqual(["feat/both", "feat/folder", "feat/kept"].map((b) => branches().includes(b)), [false, true, true]);
  for (const { id } of [both, folder, kept]) assert.ok((await chatOf(ctx, id)).archived_at !== null);
  assert.deepEqual([ctx.runner.waitsToResume(both.id), ctx.runner.queueState(both.id).paused, ctx.runner.queueState(both.id).messages.length], [false, true, 1]);
  assert.equal(ctx.runner.occupiedBy(both.id), null);
});

test("見せたあとで変更が増えた・ブランチが変わった・消えたら、何も変えずに新しい計画を返す", async () => {
  const ctx = setup();
  const { task, chatIn } = await tasksIn(ctx);
  const [a, b] = [await chatIn("feat/a"), await chatIn("feat/b")];
  const t = await task(1, [a.id, b.id]);
  const close = async (plan: ClosingPlan) => (await t.close({ archive_chats: true, picks: plan.items.map((i) => pickOf(i)) })).outcome;
  const changed = async (outcome: ClosingOutcome, reason: RegExp) => {
    assert.equal(outcome.kind, "changed", JSON.stringify(outcome));
    if (outcome.kind !== "changed") throw new Error("出し直していない");
    assert.match(outcome.reason, reason);
    assert.deepEqual([await t.state(), fs.existsSync(a.wt), (await chatOf(ctx, a.id)).archived_at, ctx.runner.occupiedBy(a.id)], ["impl_review_waiting", true, null, null]);
    return outcome.plan;
  };
  const first = await t.plan();
  fs.writeFileSync(path.join(b.wt, "new.txt"), "書きかけ\n");
  const second = await changed(await close(first), /「feat\/b」を消すと失うものが増えました/);
  assert.deepEqual(second.items.find((i) => i.branch === "feat/b")!.loss.changes, { ok: true, count: 1 });
  gitIn(b.wt)("checkout", "-q", "-b", "feat/other");
  const third = await changed(await close(second), /ブランチが変わりました/);
  gitIn(ctx.project.repo_path)("worktree", "remove", "--force", b.wt);
  const fourth = await changed(await close(third), /もうありません/);
  assert.deepEqual(fourth.items.map((i) => i.branch), ["feat/a"]);
  assert.equal((await close(fourth)).kind, "finished");
});

test("同じコミットを指すブランチを 2 つ一緒に消すときは、どちらも残らないものとして数え、出し直す", async () => {
  const ctx = setup();
  const { task, chatIn, branches } = await tasksIn(ctx);
  const [a, b] = [await chatIn("feat/a"), await chatIn("feat/b")];
  gitIn(a.wt)("commit", "-q", "--allow-empty", "-m", "ここだけ");
  gitIn(b.wt)("reset", "-q", "--hard", "feat/a");
  const t = await task(1, [a.id, b.id]);
  const plan = await t.plan();
  // 1 つずつなら、もう片方に残る
  assert.deepEqual(plan.items.map((i) => i.loss.only_here), [{ ok: true, count: 0 }, { ok: true, count: 0 }]);
  const again = (await t.close({ picks: plan.items.map((i) => pickOf(i)) })).outcome;
  if (again.kind !== "changed") throw new Error(`出し直していない: ${JSON.stringify(again)}`);
  assert.deepEqual(again.plan.items.map((i) => i.loss.only_here), [{ ok: true, count: 1 }, { ok: true, count: 1 }]);
  assert.ok(branches().includes("feat/a") && branches().includes("feat/b"));
  // 見せ直した数で選べば消せる
  assert.equal((await t.close({ picks: again.plan.items.map((i) => pickOf(i)) })).outcome.kind, "finished");
  assert.ok(!branches().includes("feat/a") && !branches().includes("feat/b"));
});

test("一部だけ消せなければ、残りは消し、しまわず・完了にせずに、できなかったことを返す。直してもう一度片付けると完了になる", async () => {
  const ctx = setup();
  const { task, chatIn } = await tasksIn(ctx);
  const [stuck, fine] = [await chatIn("feat/stuck"), await chatIn("feat/fine")];
  const t = await task(1, [stuck.id, fine.id]);
  await queue(ctx, stuck.id);
  const plan = await t.plan();
  // Git の管理フォルダを書き込めなくすると、そのワークツリーだけ消せない
  const git = gitIn(stuck.wt)("rev-parse", "--absolute-git-dir").trim();
  fs.chmodSync(git, 0o500);
  const { outcome } = await t.close({ archive_chats: true, picks: plan.items.map((i) => pickOf(i)) }).finally(() => fs.chmodSync(git, 0o700));
  if (outcome.kind !== "partial") throw new Error(`一部の失敗になっていない: ${JSON.stringify(outcome)}`);
  assert.deepEqual([outcome.result.removed.map((r) => r.name), outcome.result.failures.map((f) => [f.kind, f.name]), outcome.result.archived], [["feat/fine"], [["worktree", "feat/stuck"]], 0]);
  assert.deepEqual([await t.state(), fs.existsSync(fine.wt), (await chatOf(ctx, fine.id)).archived_at], ["impl_review_waiting", false, null]);
  assert.deepEqual(outcome.task.task.closing?.last ?? null, null, "知らせのない状態では、結果は答えだけに載る");
  assert.equal(ctx.runner.occupiedBy(stuck.id), null);
  const rest = await t.plan();
  assert.equal((await t.close({ archive_chats: true, picks: rest.items.map((i) => pickOf(i)) })).outcome.kind, "finished");
  assert.equal(await t.state(), "done");
});

test("片付けている間は、そのタスクの状態・チャットのつながり・二度目の片付けを断る。同じワークツリーを別のタスクから片付けるのも断る", async () => {
  const ctx = setup();
  const { task, chatIn } = await tasksIn(ctx);
  const { id, wt } = await chatIn("feat/shared");
  const other = await sendAndWait(ctx, { projectId: ctx.project.id, text: "同じ場所で", body: { worktree_path: wt } });
  const free = await sendAndWait(ctx, { projectId: ctx.project.id, text: "本体で" });
  const [t1, t2] = [await task(1, [id]), await task(2, [other])];
  await queue(ctx, other);
  const plan = await t1.plan();
  assert.deepEqual(plan.items[0].others, { tasks: [{ number: 2, name: "片付け 2", project: null }], chats: 1, waiting: 1 });
  const plan2 = await t2.plan();
  const closing = t1.close({ picks: [pickOf(plan.items[0])] });
  await until(() => ctx.runner.occupiedBy(other) === "held");
  for (const res of [await t1.patch({ state: "impl_review_checking", via: "menu" }), await t1.link(free), await t1.close({})]) {
    assert.equal(res.status, 409);
    assert.ok(JSON.stringify(res.body).includes(CLOSING_RUNNING_NOTE), JSON.stringify(res.body));
  }
  assert.equal((await t2.close({ picks: [pickOf(plan2.items[0])] })).status, 409);
  assert.equal((await closing).outcome.kind, "finished");
  // ほかのタスクのチャットは本体へ移り、待っていた再開は取り消される（指示は残る）
  assert.deepEqual([(await chatOf(ctx, other)).worktree_path, ctx.runner.waitsToResume(other), ctx.runner.queueState(other).messages.length], [null, false, 1]);
  assert.deepEqual([await t1.state(), await t2.state()], ["done", "impl_review_waiting"]);
  assert.equal((await t2.close({})).outcome.kind, "finished");
});

test("使い始めている途中のワークツリーは、完了なら断り、取消なら出し直す。どちらも状態は変わらず、ほかのチャットの待っている再開も残る", async () => {
  const ctx = setup();
  const { task, chatIn } = await tasksIn(ctx);
  const { id, wt } = await chatIn("feat/entering");
  const t = await task(1, [id]);
  await queue(ctx, id);
  const picks = (await t.plan()).items.map((i) => pickOf(i));
  let leave = () => {};
  const entering = ctx.runner.enterWorkplace(wt, () => new Promise<void>((done) => (leave = done)));
  assert.equal((await t.close({ picks })).status, 409);
  assert.equal((await t.close({ to: "cancelled", picks })).outcome.kind, "changed");
  assert.deepEqual([await t.state(), fs.existsSync(wt), ctx.runner.waitsToResume(id)], ["impl_review_waiting", true, true]);
  leave();
  await entering;
  assert.equal((await t.close({ to: "cancelled", cancel_reason: "いらない", picks })).outcome.kind, "finished");
  assert.deepEqual([await t.state(), fs.existsSync(wt), ctx.runner.waitsToResume(id)], ["cancelled", false, false]);
});
