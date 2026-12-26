// 機能をまたぐ筋書き: 作業場所を移す予約が待つ間に、まわりが変わったとき（チャットの場所・元のフォルダ・元のブランチ・移す先のチャット）
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import type { ReserveMoveBody } from "@shared/chat/reservation";
import { TRASH_KEEP_MS } from "@shared/trash/types";
import { setup, until } from "@/app/core/testing/testServer";
import { chatOf, eventsOf, isBusy, untilIdle } from "@/features/chat/core/testing";
import { mainChat } from "@/features/workplaceMove/core/testing";
import { systemClock } from "@/foundation/core/clock";
import { bareRemote, gitIn } from "@/foundation/core/testing/gitRepo";
import { worktreePathFor } from "@/foundation/core/workplace/worktrees";

const SLOW = 20_000;
const branchFrom = (branch: string, ref: string | null, carry = false): ReserveMoveBody => ({ to: { kind: "new", branch, base: ref === null ? null : { kind: "branch", ref } }, carry });

async function prepare(opts: Parameters<typeof setup>[0] = {}) {
  const ctx = setup({ features: ["workplaceMove", "terminal", "worktrees"], ...opts });
  const chatId = await mainChat(ctx, { "a.txt": "a\n" });
  const { runner, project, api, store } = ctx;
  const repo = project.repo_path;
  /** 作業中にする（release で終える） */
  const work = async (id = chatId) => {
    const release = ctx.provider.hold();
    await api("POST /api/chats/:chatId/messages", { params: { chatId: id }, body: { text: "先の作業" } });
    await until(() => isBusy(ctx, id));
    return release;
  };
  const reserve = (body: ReserveMoveBody) => runner.reserveMove(chatId, body, () => ({ text: "実装して" }));
  /** 移り終えて、頼む文の作業も済んだあとの、最後の区切り */
  const moved = async () => {
    await until(() => runner.reservationOf(chatId) === null, SLOW);
    await untilIdle(ctx, chatId);
    const last = (await eventsOf(ctx, chatId, { types: ["workplace_moved"] })).at(-1);
    assert.equal(last?.type, "workplace_moved");
    return last.data;
  };
  const makeWorktree = async (branch: string) => {
    await api("POST /api/projects/:projectId/git/worktrees", { params: { projectId: project.id }, body: { branch } });
    return worktreePathFor(repo, branch);
  };
  const read = (dir: string) => fs.readFileSync(path.join(dir, "a.txt"), "utf8");
  const write = (dir: string, text: string) => fs.writeFileSync(path.join(dir, "a.txt"), text);
  return { ...ctx, store, chatId, repo, git: gitIn(repo), work, reserve, moved, makeWorktree, read, write };
}

test("待つ間にチャットの場所が変わっていたら、いまの場所の変更は持っていかずに移り、そう知らせる", async () => {
  const t = await prepare();
  const there = await t.makeWorktree("feat/there");
  t.write(t.repo, "本体の書きかけ\n");
  const release = await t.work();
  await t.reserve(branchFrom("feat/x", null, true));
  t.store.chats.write(t.chatId, { worktree_path: there });
  t.write(there, "別の作業の書きかけ\n");
  release();
  const data = await t.moved();
  assert.deepEqual([data.carry_skipped, data.carried], ["moved", undefined]);
  const { worktree_path } = await chatOf(t, t.chatId);
  assert.equal(worktree_path, await worktreePathFor(t.repo, "feat/x"));
  assert.deepEqual([t.repo, there, worktree_path].map(t.read), ["本体の書きかけ\n", "別の作業の書きかけ\n", "a\n"]);
});

test("名前だけを直してやり直しても、待つ間に変わった、いまの場所の変更は持っていかない", async () => {
  const t = await prepare();
  const there = await t.makeWorktree("feat/there");
  t.write(t.repo, "本体の書きかけ\n");
  const release = await t.work();
  await t.reserve(branchFrom("feat/x", null, true));
  t.git("branch", "feat/x");
  t.store.chats.write(t.chatId, { worktree_path: there });
  t.write(there, "別の作業の書きかけ\n");
  release();
  await until(() => t.runner.reservationOf(t.chatId)?.move.wait === "failed", SLOW);
  await t.runner.startReservation(t.chatId, t.runner.reservationOf(t.chatId)!.id, { fix: branchFrom("feat/y", null, true) });
  assert.equal((await t.moved()).carry_skipped, "moved");
  assert.deepEqual([t.repo, there, await worktreePathFor(t.repo, "feat/y")].map(t.read), ["本体の書きかけ\n", "別の作業の書きかけ\n", "a\n"]);
});

test("ワークツリーを作る間に元の作業場所のフォルダが消えても、移すのは止めず、変更は持っていけなかったと知らせる", async () => {
  const t = await prepare();
  const there = await t.makeWorktree("feat/there");
  t.store.chats.write(t.chatId, { worktree_path: there });
  t.write(there, "書きかけ\n");
  const creator = t.k.workplace.creator();
  t.k.workplace.provideCreator({
    ...creator,
    createWorktree: async (...args) => {
      const made = await creator.createWorktree(...args);
      t.git("worktree", "remove", "--force", there);
      return made;
    },
  });
  await t.reserve(branchFrom("feat/x", "refs/heads/main", true));
  assert.equal((await t.moved()).carry_skipped, "missing");
  assert.equal((await chatOf(t, t.chatId)).branch, "feat/x");
});

test("予約が待つ間は、日数が過ぎても、元に選んだリモートのブランチのコミットを Git の掃除から守る。取りやめたら消す", async () => {
  let ahead = 0;
  const now = () => Date.now() + ahead;
  const t = await prepare({ clock: { ...systemClock, now, iso: () => new Date(now()).toISOString() } });
  t.git("remote", "add", "origin", bareRemote(t.repo));
  t.git("push", "-q", "origin", "main:feat/base");
  t.git("fetch", "-q", "origin");
  const release = await t.work();
  await t.reserve(branchFrom("feat/x", "refs/remotes/origin/feat/base"));
  ahead = TRASH_KEEP_MS + 60_000;
  const kept = async () => {
    await t.trashBin.sweep();
    return t.git("for-each-ref", "--format=%(objectname)", "refs/kickoff/move-base").trim();
  };
  assert.equal(await kept(), t.git("rev-parse", "main").trim());
  await t.runner.cancelReservations([t.chatId]);
  assert.equal(await kept(), "");
  release();
  await untilIdle(t, t.chatId);
});

test("待つ間に元の作業場所のフォルダがなくなっていたら、変更は持っていけなかったと知らせて移る", async () => {
  const t = await prepare();
  const there = await t.makeWorktree("feat/there");
  t.store.chats.write(t.chatId, { worktree_path: there });
  t.write(there, "書きかけ\n");
  const release = await t.work();
  await t.reserve(branchFrom("feat/x", "refs/heads/main", true));
  t.git("worktree", "remove", "--force", there);
  release();
  assert.equal((await t.moved()).carry_skipped, "missing");
  assert.equal((await chatOf(t, t.chatId)).branch, "feat/x");
});

test("元に選んだリモートのブランチが待つ間に消えていたら、予約したときのコミットから作る", async () => {
  const t = await prepare();
  t.git("remote", "add", "origin", bareRemote(t.repo));
  t.git("switch", "-q", "-c", "feat/base");
  t.git("commit", "-q", "--allow-empty", "-m", "元");
  const tip = t.git("rev-parse", "HEAD").trim();
  t.git("push", "-q", "origin", "feat/base");
  t.git("switch", "-q", "main");
  t.git("branch", "-q", "-D", "feat/base");
  const release = await t.work();
  await t.reserve(branchFrom("feat/x", "refs/remotes/origin/feat/base"));
  assert.equal(t.runner.reservationOf(t.chatId)?.move.to.base_sha, tip);
  assert.equal(t.git("for-each-ref", "--format=%(objectname)", "refs/kickoff/move-base").trim(), tip);
  t.git("update-ref", "-d", "refs/remotes/origin/feat/base");
  release();
  assert.equal((await t.moved()).base_gone, "origin/feat/base");
  assert.equal(t.git("rev-parse", "feat/x").trim(), tip);
});

test("元に選んだリモートのブランチが消えたあとに、名前だけを直してやり直しても、予約したときのコミットから作る", async () => {
  const t = await prepare();
  t.git("remote", "add", "origin", bareRemote(t.repo));
  t.git("push", "-q", "origin", "main:feat/base");
  t.git("fetch", "-q", "origin");
  const tip = t.git("rev-parse", "main").trim();
  t.git("commit", "-q", "--allow-empty", "-m", "あと");
  const base = "refs/remotes/origin/feat/base";
  const release = await t.work();
  await t.reserve(branchFrom("feat/x", base));
  t.git("update-ref", "-d", base);
  t.runner.cancel(t.chatId);
  await until(() => t.runner.reservationOf(t.chatId)?.move.wait === "stopped");
  release();
  const id = t.runner.reservationOf(t.chatId)!.id;
  await assert.rejects(t.runner.startReservation(t.chatId, id, { fix: branchFrom("feat/y", "refs/remotes/origin/feat/other") }), /元に選んだブランチが見つかりません/);
  await t.runner.startReservation(t.chatId, id, { fix: branchFrom("feat/y", base) });
  assert.equal((await t.moved()).base_gone, "origin/feat/base");
  assert.equal(t.git("rev-parse", "feat/y").trim(), tip);
});

test("移した先で作業中のほかのチャットの数を、区切りに残す", async () => {
  const t = await prepare();
  const there = await t.makeWorktree("feat/there");
  const other = t.store.chats.create({ project_id: t.project.id, provider: "claude", title: "ほか", status: "completed", worktree_path: there }).id;
  const release = await t.work(other);
  await t.reserve({ to: { kind: "existing", path: there }, carry: false });
  await until(() => t.store.chats.get(t.chatId)?.worktree_path === there, SLOW);
  release();
  assert.equal((await t.moved()).busy, 1);
});
