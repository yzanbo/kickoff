// 機能をまたぐ筋書き: 作業場所を移してから送る予約（chat）× 用意と片付け（workplaceMove）× ワークツリーを作る・消す（worktrees）。本物の Git で確かめる
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import type { ReserveMoveBody } from "@shared/chat/reservation";
import { localRef } from "@shared/foundation/worktreeBase";
import { errorOf, setup, until } from "@/app/core/testing/testServer";
import { chatOf, eventsOf, isBusy, untilIdle } from "@/features/chat/core/testing";
import { mainChat, movesAndSends } from "@/features/workplaceMove/core/testing";
import { gitIn } from "@/foundation/core/testing/gitRepo";
import { worktreePathFor } from "@/foundation/core/workplace/worktrees";

const newBranch = (branch: string, over: Partial<ReserveMoveBody> = {}): ReserveMoveBody => ({ to: { kind: "new", branch, base: null }, carry: false, ...over });
const SLOW = 20_000;

async function prepare() {
  const ctx = setup({ features: ["workplaceMove", "terminal", "worktrees", "childChats"] });
  const chatId = await mainChat(ctx, { "a.txt": "a\n" });
  const { runner, project } = ctx;
  const repo = project.repo_path;
  const git = gitIn(repo);
  const branches = () => git("branch", "--format=%(refname:short)").trim().split("\n");
  const reserve = (body: ReserveMoveBody, text: string | null = "実装して", id = chatId) => runner.reserveMove(id, body, text === null ? null : () => ({ text }));
  /** 作業中にする（release で終える） */
  const busy = async () => {
    const release = ctx.provider.hold();
    await ctx.api("POST /api/chats/:chatId/messages", { params: { chatId }, body: { text: "先の作業" } });
    await until(() => isBusy(ctx, chatId));
    return release;
  };
  const reservation = () => runner.reservationOf(chatId)?.move;
  return { ...ctx, chatId, repo, git, branches, reserve, busy, reservation, folderOf: (branch: string) => worktreePathFor(repo, branch) };
}

test("変更を持って新しいワークツリーへ移り、区切りのあとに頼む文を送る", async () => {
  const t = await prepare();
  fs.writeFileSync(path.join(t.repo, "a.txt"), "書きかけ\n");
  await t.reserve(newBranch("feat/x", { carry: true }));
  await until(() => t.reservation() === undefined, SLOW);
  await untilIdle(t, t.chatId);
  const folder = await t.folderOf("feat/x");
  const chat = await chatOf(t, t.chatId);
  assert.deepEqual([chat.worktree_path, chat.branch, chat.status], [folder, "feat/x", "completed"]);
  assert.deepEqual([fs.readFileSync(path.join(folder, "a.txt"), "utf8"), fs.readFileSync(path.join(t.repo, "a.txt"), "utf8")], ["書きかけ\n", "a\n"]);
  assert.deepEqual(await movesAndSends(t, t.chatId), ["こんにちは", "（移した）", "実装して"]);
});

test("用意の途中でやめると、変更を元へ戻し、作ったワークツリーとブランチを消す。文は送らない", async () => {
  const t = await prepare();
  fs.writeFileSync(path.join(t.repo, "a.txt"), "書きかけ\n");
  const { id } = await t.reserve(newBranch("feat/x", { carry: true }));
  await until(() => t.reservation()?.stage === "making");
  t.runner.cancelReservation(t.chatId, id);
  await untilIdle(t, t.chatId, SLOW);
  assert.equal(t.reservation(), undefined);
  assert.deepEqual([t.branches(), fs.existsSync(await t.folderOf("feat/x")), t.git("stash", "list")], [["main"], false, ""]);
  assert.equal(fs.readFileSync(path.join(t.repo, "a.txt"), "utf8"), "書きかけ\n");
  assert.deepEqual([(await chatOf(t, t.chatId)).worktree_path, await movesAndSends(t, t.chatId)], [null, ["こんにちは"]]);
});

test("用意の途中でやめて、作ったワークツリーを消せなかったら、その理由だけを出す（止める合図の値を混ぜない）", async () => {
  for (const newChat of [false, true]) {
    const t = await prepare();
    // 取り出したところで、利用者がワークツリーをロックする。取りやめるまで待つ
    const go = path.join(t.repo, ".git", "go");
    const hook = path.join(t.repo, ".git", "hooks", "post-checkout");
    fs.mkdirSync(path.dirname(hook), { recursive: true });
    fs.writeFileSync(hook, `#!/bin/sh\ngit worktree lock --reason x .\nuntil [ -e '${go}' ]; do sleep 0.05; done\n`, { mode: 0o755 });
    let id = t.chatId;
    if (newChat) {
      ({ id } = t.store.chats.create({ project_id: t.project.id, provider: "claude", title: "新しい", status: "completed" }));
      t.runner.addReserved(id, await t.runner.planMove(null, t.project, newBranch("feat/x")), { text: "はじめの依頼" }, { from_draft: null });
    } else await t.reserve(newBranch("feat/x"));
    const row = () => t.runner.reservationOf(id);
    const folder = await t.folderOf("feat/x");
    await until(() => fs.existsSync(folder), SLOW);
    t.runner.cancelReservation(id, row()!.id);
    fs.writeFileSync(go, "");
    await until(() => row()?.move.wait === "failed", SLOW);
    assert.deepEqual([row()?.move.cleanup_failed, row()?.move.error], [true, "移すために作ったワークツリー（feat/x）を消せませんでした"]);
  }
});

test("待つ間に同じ名前のブランチができていたら、消さずに失敗とし、名前を直してやり直せる", async () => {
  const t = await prepare();
  const release = await t.busy();
  const { id } = await t.reserve(newBranch("feat/x"));
  t.git("branch", "feat/x");
  release();
  await until(() => t.reservation()?.wait === "failed", SLOW);
  const failed = await chatOf(t, t.chatId);
  assert.deepEqual([t.reservation()?.fix, t.reservation()?.work, failed.status, failed.worktree_path], ["name", null, "failed", null]);
  assert.deepEqual(t.branches().sort(), ["feat/x", "main"]);
  await assert.rejects(t.runner.startReservation(t.chatId, id, { fix: newBranch("feat/x") }), /がもうあります/);
  await t.runner.startReservation(t.chatId, id, { fix: newBranch("feat/y") });
  await until(() => t.reservation() === undefined, SLOW);
  await untilIdle(t, t.chatId);
  const chat = await chatOf(t, t.chatId);
  assert.deepEqual([chat.worktree_path, chat.status, chat.error], [await t.folderOf("feat/y"), "completed", null]);
});

test("新しいチャットの初めの作業場所: 用意が済むまで何も始めず、区切りを置かずに、その場所で最初の文を送る", async () => {
  const t = await prepare();
  const body = newBranch("feat/x");
  const planned = await t.runner.planMove(null, t.project, body);
  const { id } = t.store.chats.create({ project_id: t.project.id, provider: "claude", title: "新しい", status: "completed" });
  t.runner.addReserved(id, planned, { text: "はじめの依頼" }, { from_draft: null });
  assert.throws(() => t.runner.requirePlaced(id), /作業場所を用意しています/);
  await until(() => t.runner.reservationOf(id) === null, SLOW);
  await untilIdle(t, id);
  t.runner.requirePlaced(id);
  const chat = await chatOf(t, id);
  assert.deepEqual([chat.worktree_path, chat.branch], [await t.folderOf("feat/x"), "feat/x"]);
  assert.deepEqual((await eventsOf(t, id, { types: ["user", "workplace_moved"] })).map((e) => e.type), ["user"]);
});

test("新しいチャットなら、もうあるブランチを取り出せる。やめても、そのブランチは消さない", async () => {
  const t = await prepare();
  t.git("branch", "feat/old");
  const body: ReserveMoveBody = { to: { kind: "new", branch: "feat/old", base: { kind: "checkout" } }, carry: false };
  await assert.rejects(t.reserve(body), /新しいチャットを始めるときだけ/);
  const planned = await t.runner.planMove(null, t.project, body);
  const { id } = t.store.chats.create({ project_id: t.project.id, provider: "claude", title: "新しい", status: "completed" });
  const row = t.runner.addReserved(id, planned, { text: "続きを" }, { from_draft: null });
  await until(() => t.runner.reservationOf(id)?.move.stage === "making");
  t.runner.cancelReservation(id, row.id);
  // 空のまま残る新しいチャットは、取りやめるとゴミ箱へ入る
  await until(() => t.store.chats.get(id) === undefined, SLOW);
  assert.deepEqual(t.branches().sort(), ["feat/old", "main"]);
});

test("待っている予約の元のブランチと移す先は、消せない。元の名前が変われば、予約もついていく", async () => {
  const t = await prepare();
  t.git("branch", "dev");
  const wt = ((await t.api("POST /api/projects/:projectId/git/worktrees", { params: { projectId: t.project.id }, body: { branch: "feat/there" } })).body as { path: string; main: boolean }[]).find((w) => !w.main)!.path;
  const release = await t.busy();
  await t.reserve({ to: { kind: "new", branch: "feat/x", base: { kind: "branch", ref: localRef("dev") } }, carry: false });
  assert.equal((await t.moveBases.reservedBy(t.repo, [localRef("dev")]))?.ref, localRef("dev"));
  assert.equal(await t.moveBases.reservedBy(t.repo, [localRef("dev")], t.chatId), null);
  await t.moveBases.renamed(t.repo, "dev", "develop");
  assert.deepEqual([t.reservation()?.to.base, t.reservation()?.to.label], [{ kind: "branch", ref: localRef("develop") }, "新しいワークツリー（feat/x、元: develop）"]);
  await t.runner.cancelReservations([t.chatId]);

  await t.reserve({ to: { kind: "existing", path: wt }, carry: false });
  assert.notEqual(t.moveBases.movingTo(wt), null);
  const removed = await t.api("POST /api/projects/:projectId/git/worktrees/remove", { params: { projectId: t.project.id }, body: { path: wt, force: true } });
  assert.deepEqual([removed.status, fs.existsSync(wt)], [400, true]);
  assert.match(errorOf(removed), /このワークツリーへ移る予約をしている/);
  release();
  await until(() => t.reservation() === undefined, SLOW);
  await untilIdle(t, t.chatId);
  assert.equal((await chatOf(t, t.chatId)).worktree_path, wt);
});
