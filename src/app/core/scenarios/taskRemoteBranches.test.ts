// 機能をまたぐ筋書き: タスクの片付けで GitHub 側のブランチも消す（tasks の計画と手順 × worktrees の確かめと後片付け × github の答え）。
// GitHub の答えは偽物、ブランチが実際に消えるかは一時の手元のリモートで見る
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import type { BranchItem, ClosingItem, ClosingOutcome, ClosingPlan, RemoteCheckResult, WorktreeItem } from "@shared/tasks/closing";
import type { RemoteDeleteRequest } from "@shared/worktrees/remoteBranch";
import { setupLeftovers } from "@/app/core/testing/leftoverTasks";
import { until } from "@/app/core/testing/testServer";
import { bareRemote, gitIn } from "@/foundation/core/testing/gitRepo";

/** 取ってくる URL は GitHub の o/r（記録するリポジトリの名前になる）、プッシュは手元のリモートへ届く origin のあるプロジェクト */
function setupRemotes() {
  const t = setupLeftovers();
  const remote = bareRemote();
  t.git("remote", "add", "origin", "https://github.com/o/r.git");
  t.git("remote", "set-url", "--push", "origin", remote);
  t.git("push", "-q", "origin", "main", "main:develop");
  /** ワークツリーのチャットで 1 つコミットし、origin へプッシュして、PR をマージしたことにする（squash なので、手元の main には入らない） */
  const merged = async (branch: string, number: number) => {
    const chat = await t.chatIn(branch);
    gitIn(chat.wt)("commit", "-q", "--allow-empty", "-m", branch);
    gitIn(chat.wt)("push", "-q", "-u", "origin", branch);
    const tip = t.git("rev-parse", branch).trim();
    t.prFake.merged[branch] = { number, url: "u", head_sha: tip };
    return { ...chat, tip };
  };
  const heads = () => gitIn(remote)("for-each-ref", "--format=%(refname:short)", "refs/heads").trim().split("\n");
  const settled = () => until(() => t.worktreeCleanups.count() === 0);
  return { ...t, remote, merged, heads, settled };
}

const local = (plan: ClosingPlan): WorktreeItem | BranchItem => {
  const [item] = plan.items;
  if (!item || item.kind === "remote_branch") throw new Error(`手元のものがない: ${JSON.stringify(plan.items)}`);
  return item;
};
const pickOf = (item: WorktreeItem | BranchItem, delete_remote: RemoteDeleteRequest | null) =>
  item.kind === "branch"
    ? { kind: item.kind, branch: item.branch, delete_remote, seen: item.loss }
    : { kind: item.kind, path: item.path, branch: item.branch, folder: item.folder, delete_branch: true, delete_remote, seen: item.loss, down_volumes: false, drop_db_connections: false, close_terminals: false };
/** 見せた答えのとおりに消す頼み */
const requestOf = ({ target, verdict }: RemoteCheckResult): RemoteDeleteRequest => {
  if (target === null || verdict.kind !== "deletable") throw new Error(`消せない: ${JSON.stringify(verdict)}`);
  return { target, seen_tip: verdict.tip };
};
const partial = (outcome: ClosingOutcome) => {
  if (outcome.kind !== "partial") throw new Error(`一部の失敗になっていない: ${JSON.stringify(outcome)}`);
  return outcome.result;
};
const kinds = (items: ClosingItem[]) => items.map((i) => `${i.kind} ${i.branch}`);

test("PR がマージ済みなら、ワークツリーとブランチと一緒に GitHub 側も消せる。選ばなければ GitHub 側は残る。squash でマージしたコミットは、失うものに数えない", async () => {
  const t = setupRemotes();
  const chats = [await t.merged("feat/both", 5), await t.merged("feat/keep", 6)];
  const task = await t.task(1, chats, ["feat/both", "feat/keep"]);
  const checks = await task.remotes();
  assert.deepEqual(checks.map((c) => [c.key, c.verdict.kind, c.crossed, c.merged_heads]), chats.map((c) => [`worktree:${c.wt}`, "deletable", null, [c.tip]]));
  const counted = { remotes: ["origin/feat/both"], merged: chats.map((c) => c.tip) };
  const query = { deleting: "feat/both feat/keep", remotes: "origin/feat/both" };
  const lost = (plan: ClosingPlan) => plan.items.map((i) => i.kind !== "remote_branch" && [i.loss.only_here, i.loss.unpushed].map((c) => c.ok && c.count));
  assert.deepEqual(lost(await task.plan(query)), [[1, 1], [0, 0]]);
  const plan = await task.plan({ ...query, merged: counted.merged.join(" ") });
  assert.deepEqual(lost(plan), [[0, 0], [0, 0]]);
  const [both, keep] = plan.items as WorktreeItem[];
  assert.equal((await task.close([pickOf(both!, requestOf(checks[0]!)), pickOf(keep!, null)], { counted })).kind, "finished");
  await t.settled();
  assert.deepEqual([t.branches(), t.heads()], [["main"], ["develop", "feat/keep", "main"]]);
});

test("マージのあと GitHub 側が自動で消えていても、失うコミットの注意は出ない。押したときも同じ数え方なので、出し直しにならない", async () => {
  const t = setupRemotes();
  const chat = await t.merged("feat/auto", 5);
  const task = await t.task(1, [chat], ["feat/auto"]);
  gitIn(t.remote)("update-ref", "-d", "refs/heads/feat/auto");
  const [check] = await task.remotes();
  assert.deepEqual([check!.verdict, check!.merged_heads], [{ kind: "deleted" }, [chat.tip]]);
  // 手元の origin/feat/auto は残っているので、除かないと 0 件に見える。PR のコミットも除くと、取り込み済みだと分かる
  const [gone, answered] = [{ remotes: ["origin/feat/auto"], merged: [] as string[] }, { remotes: ["origin/feat/auto"], merged: [chat.tip] }];
  const seen = async (c: typeof gone) => local(await task.plan({ remotes: c.remotes.join(" "), merged: c.merged.join(" ") }));
  assert.deepEqual([(await seen(gone)).loss.only_here, (await seen(answered)).loss.only_here, (await seen(answered)).loss.unpushed], [{ ok: true, count: 1 }, { ok: true, count: 0 }, { ok: true, count: 0 }]);
  const pick = pickOf(await seen(answered), null);
  assert.equal((await task.close([pick], { counted: gone })).kind, "changed");
  assert.equal((await task.close([pick], { counted: answered })).kind, "finished");
  // 取り込み済みでも、控えから戻せる
  assert.equal(t.trash().length, 1);
});

test("手元のブランチが先に消えても、GitHub 側だけに残ったものを出して消せる。追いかけ先が develop でも、develop は消さない", async () => {
  const t = setupRemotes();
  const chat = await t.merged("feat/only", 5);
  t.git("branch", "-q", "--set-upstream-to=origin/develop", "feat/only");
  const task = await t.task(1, [chat], ["feat/only"]);
  await t.leave(chat.id);
  t.git("worktree", "remove", "--force", chat.wt);
  t.git("branch", "-D", "feat/only");
  assert.deepEqual((await task.plan()).items, [{ kind: "remote_branch", remote: "origin", branch: "feat/only", also_in: [] }]);
  const [check] = await task.remotes();
  assert.deepEqual([check!.key, check!.target, check!.crossed], ["remote:origin/feat/only", { remote: "origin", branch: "feat/only" }, "origin/develop"]);
  const pick = { kind: "remote_branch", request: requestOf(check!) } as const;
  // 見せたあとで手元に同じ名前のブランチができたら、消さずに出し直す
  t.git("branch", "feat/only", "main");
  const changed = await task.close([pick]);
  assert.match(changed.kind === "changed" ? changed.reason : "", /GitHub 側のブランチ「feat\/only」は、いまは片付けられません/);
  t.git("branch", "-D", "feat/only");
  // タスクに残っていないブランチは、頼まれても消さない
  assert.equal((await task.close([{ kind: "remote_branch", request: { ...pick.request, target: { remote: "origin", branch: "develop" } } }])).kind, "changed");
  assert.equal((await task.close([pick])).kind, "finished");
  await t.settled();
  assert.deepEqual([t.heads(), (await task.remotes()).map((r) => r.verdict.kind)], [["develop", "main"], ["deleted"]]);
});

test("GitHub 側をもう片付けている途中なら、手元だけを消して、始められなかったことを返す。先に始めたほうは最後まで進む", async () => {
  const t = setupRemotes();
  const chat = await t.merged("feat/busy", 5);
  const task = await t.task(1, [chat], ["feat/busy"]);
  await t.leave(chat.id);
  t.git("worktree", "remove", "--force", chat.wt);
  const request = requestOf((await task.remotes())[0]!);
  let go = () => {};
  const gate = new Promise<void>((resolve) => (go = resolve));
  t.prFake.onRemoteCheck = () => gate;
  await t.worktreeRemoval.removeRemote(t.project, request, null);
  const result = partial(await task.close([pickOf(local(await task.plan()), request)]));
  assert.deepEqual([result.removed.map((r) => r.name), result.remotes_started], [["feat/busy"], []]);
  assert.deepEqual(result.failures.map((f) => [f.kind, f.name]), [["remote_branch", "feat/busy"]]);
  assert.match(result.failures[0]!.reason, /いま片付けている途中です/);
  go();
  await t.settled();
  assert.deepEqual([t.branches(), t.heads()], [["main"], ["develop", "main"]]);
  assert.deepEqual(kinds((await task.plan()).items), ["remote_branch feat/busy"]);
});

test("ワークツリーは片付いたのに手元のブランチを消せなければ、ブランチを消したとも、GitHub 側を消し始めたとも答えない（GitHub 側は残る）", async () => {
  const t = setupRemotes();
  const chat = await t.merged("feat/stuck", 5);
  const task = await t.task(1, [chat], ["feat/stuck"]);
  const request = requestOf((await task.remotes())[0]!);
  fs.rmSync(chat.wt, { recursive: true });
  const pick = pickOf(local(await task.plan()), request);
  // ほかの Git がブランチを書き換えている途中のまま
  fs.writeFileSync(path.join(t.project.repo_path, ".git", "refs", "heads", "feat", "stuck.lock"), "");
  const result = partial(await task.close([pick]));
  assert.deepEqual([result.removed.map((r) => [r.kind, r.branch_deleted]), result.remotes_started], [[["worktree", false]], []]);
  assert.match(result.failures[0]!.reason, /ブランチ「feat\/stuck」を消せませんでした/);
  await t.settled();
  assert.deepEqual([t.branches(), t.heads()], [["feat/stuck", "main"], ["develop", "feat/stuck", "main"]]);
});

test("手元のブランチを消したところでアプリを終えるなら、GitHub 側は消し始めずに残す", async () => {
  const t = setupRemotes();
  const chat = await t.merged("feat/quit", 5);
  const task = await t.task(1, [chat], ["feat/quit"]);
  await t.leave(chat.id);
  t.git("worktree", "remove", "--force", chat.wt);
  const request = requestOf((await task.remotes())[0]!);
  const pick = pickOf(local(await task.plan()), request);
  let stopping: Promise<unknown> | null = null;
  t.tasksApi.provideWorktrees({
    ...t.worktreeRemoval,
    removeBranch: async (...args) => {
      const done = await t.worktreeRemoval.removeBranch(...args);
      stopping = Promise.all(t.assembled.features.map((f) => f.lingering?.settle()));
      return done;
    },
  });
  const result = partial(await task.close([pick]));
  await stopping;
  assert.deepEqual([result.removed.map((r) => r.name), result.remotes_started], [["feat/quit"], []]);
  assert.deepEqual(result.failures, [{ kind: "remote_branch", name: "feat/quit", reason: "アプリを終えるので、消さずに残しました" }]);
  assert.deepEqual([t.branches(), t.heads()], [["main"], ["develop", "feat/quit", "main"]]);
});
