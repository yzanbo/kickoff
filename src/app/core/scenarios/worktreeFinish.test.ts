// 機能をまたぐ筋書き: ワークツリーの後始末（worktrees）× PR のマージ済み（github）× 控え（trash）× チャットの作業場所・予約（chat）。
// 画面の「消す」と AI の finish_worktree: 確かめ・控え（ゴミ箱に 3 日）・予約・戻す
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { onTestFinished, test } from "vitest";
import { TRASH_KEEP_MS } from "@shared/trash/types";
import { errorOf, setup, until } from "@/app/core/testing/testServer";
import { breakTrashCopyOf } from "@/app/core/testing/unsavedTip";
import { bareRemote, gitIn, gitRepo, moveToMissingDisk } from "@/foundation/core/testing/gitRepo";
import { chatOf, eventsOf, isBusy, liveOf, noticesOf, sendAndWait } from "@/features/chat/core/testing";

type Ctx = ReturnType<typeof setup>;

/** Git のプロジェクトと、新しいワークツリーで動かして終わったチャット */
async function worktreeChat(ctx: Ctx, branch: string) {
  const chatId = await sendAndWait(ctx, { projectId: ctx.project.id, text: "並行で", body: { new_worktree_branch: branch } });
  return { chatId, wt: (await chatOf(ctx, chatId)).worktree_path! };
}

/** 本体で動かして終わったチャット */
const mainChat = (ctx: Ctx) => sendAndWait(ctx, { projectId: ctx.project.id, text: "本体で" });

/** 作業場所を移した区切り（片付けて本体に戻した） */
const moves = async (ctx: Ctx, chatId: number) => (await eventsOf(ctx, chatId)).flatMap((e) => (e.type === "workplace_moved" ? [e.data] : []));
const refs = (repo: string) => execFileSync("git", ["for-each-ref", "--format=%(refname)", "refs/kickoff/"], { cwd: repo }).toString().trim();

test("画面の「消す」: フォルダごとゴミ箱に 3 日残り（失うもの = force の変更・delete_branch の取り込んでいないコミットは名前に出し、ブランチの先は控えの参照に入れる）、戻すと変更も戻る", async () => {
  const ctx = setup();
  const { api, project, store } = ctx;
  const { dir: repo } = gitRepo({ dir: project.repo_path, files: { "a.txt": "a\n", "gone.txt": "x\n" } });
  const { chatId, wt } = await worktreeChat(ctx, "feat/d");
  fs.writeFileSync(path.join(wt, "d.txt"), "d\n");
  gitIn(wt)("add", "d.txt");
  gitIn(wt)("commit", "-q", "-m", "d");
  fs.writeFileSync(path.join(wt, "a.txt"), "書きかけ\n");
  fs.writeFileSync(path.join(wt, "new.txt"), "まだ Git にない\n");
  fs.rmSync(path.join(wt, "gone.txt"));
  const removed = await api("POST /api/projects/:projectId/git/worktrees/remove", { params: { projectId: project.id }, body: { path: wt, force: true, delete_branch: true } });
  assert.equal(removed.status, 200);
  assert.equal(fs.existsSync(wt), false);
  assert.equal(store.chats.get(chatId)?.worktree_path, null);
  assert.equal(store.chats.get(chatId)?.finished_worktree_branch, "feat/d");
  // 本体に戻した区切りを置く（片付けた理由・コミットしていない変更はゴミ箱に入れたこと）
  const [moved] = await moves(ctx, chatId);
  assert.deepEqual([moved.reason, moved.from.worktree_path, moved.from.branch, moved.to.worktree_path, moved.backed_up], ["worktree_finished", wt, "feat/d", null, true]);
  const [item] = (await api("GET /api/projects/:projectId/trash", { params: { projectId: project.id } })).body;
  assert.equal(item.kind, "worktree");
  assert.equal(item.label, "ワークツリー feat/d（取り込んでいないコミット 1 個・変更 3 ファイル）");
  assert.equal(item.by_chat_id, null);
  assert.match(refs(repo), /^refs\/kickoff\/trash\/.*\/branch$/);
  // 戻す: ブランチ（取り込んでいないコミットも）と途中の変更（まだ Git にないファイル・消したファイルも）が戻り、控えの参照は消える
  assert.equal((await api("POST /api/trash/:itemId/restore", { params: { itemId: item.id }, body: {} })).status, 200);
  assert.equal(fs.readFileSync(path.join(wt, "d.txt"), "utf8"), "d\n");
  assert.equal(fs.readFileSync(path.join(wt, "a.txt"), "utf8"), "書きかけ\n");
  assert.equal(fs.readFileSync(path.join(wt, "new.txt"), "utf8"), "まだ Git にない\n");
  assert.equal(fs.existsSync(path.join(wt, "gone.txt")), false);
  assert.equal(gitIn(wt)("diff", "--cached", "--name-only").trim(), "", "戻した変更はコミットしていない変更のまま");
  assert.equal(refs(repo), "");
  assert.equal((await api("GET /api/projects/:projectId/trash", { params: { projectId: project.id } })).body.length, 0);
});

test("画面の「消す」: 失うものがなくてもフォルダはゴミ箱に入り、ブランチを消すなら先も控えに入れる。3 日たったらフォルダも控えの参照も消える", async () => {
  const ctx = setup();
  const { api, project, trashBin, trashClock } = ctx;
  const { dir: repo } = gitRepo({ dir: project.repo_path, files: { "a.txt": "a\n" } });
  const { chatId, wt } = await worktreeChat(ctx, "feat/clean");
  assert.equal((await api("POST /api/projects/:projectId/git/worktrees/remove", { params: { projectId: project.id }, body: { path: wt, delete_branch: true } })).status, 200);
  const [clean] = (await api("GET /api/projects/:projectId/trash", { params: { projectId: project.id } })).body;
  assert.deepEqual([clean.kind, clean.label], ["worktree", "ワークツリー feat/clean"]);
  assert.match(refs(repo), /^refs\/kickoff\/trash\/.*\/branch$/);
  // 片付けた印は、そのチャットでまた送ったら外れ、最後に作業したブランチは本体のいまのブランチになる
  assert.equal(ctx.store.chats.get(chatId)?.finished_worktree_branch, "feat/clean");
  await api("POST /api/chats/:chatId/messages", { params: { chatId: chatId }, body: { text: "本体で続き" } });
  await until(() => ctx.store.chats.get(chatId)?.status === "completed");
  assert.deepEqual([ctx.store.chats.get(chatId)?.finished_worktree_branch, ctx.store.chats.get(chatId)?.branch], [null, "main"]);
  // 取り込んでいないコミットごと消したものは、3 日でフォルダも控えの参照も消える
  const { wt: wt2 } = await worktreeChat(ctx, "feat/x");
  gitIn(wt2)("commit", "-q", "--allow-empty", "-m", "x");
  assert.equal((await api("POST /api/projects/:projectId/git/worktrees/remove", { params: { projectId: project.id }, body: { path: wt2, delete_branch: true } })).status, 200);
  assert.notEqual(refs(repo), "");
  const held = trashBin.items.list(project.id).map((item) => path.join(trashBin.placeOf(item), item.id));
  assert.ok(held.every((dir) => fs.existsSync(dir)));
  trashClock.now += TRASH_KEEP_MS + 1000;
  await trashBin.sweep();
  assert.equal(refs(repo), "");
  assert.ok(held.every((dir) => !fs.existsSync(dir)));
  assert.equal(trashBin.items.list(project.id).length, 0);
});

test("AI の後始末（本体のチャットから）: ローカルで取り込み済みならその場で消し、結果をお知らせと AI に返す文に出す", async () => {
  const ctx = setup();
  const { project, store, worktreeFinisher } = ctx;
  const { dir: repo, git } = gitRepo({ dir: project.repo_path, files: { "a.txt": "a\n" } });
  const { chatId: wtChat, wt } = await worktreeChat(ctx, "feat/m");
  fs.writeFileSync(path.join(wt, "m.txt"), "m\n");
  gitIn(wt)("add", "m.txt");
  gitIn(wt)("commit", "-q", "-m", "m");
  git("merge", "-q", "feat/m");
  const main = await mainChat(ctx);
  const cleanups: [string, string | null][] = [];
  onTestFinished(ctx.bus.subscribe((e) => void (e.type === "worktree_cleanup" && e.path === wt && cleanups.push([e.state, e.window_id]))));
  // 指さないと、いまあるワークツリーを添えて断る
  await assert.rejects(worktreeFinisher.finishFromChat(main, undefined), /いまあるワークツリー: feat\/m/);
  const text = await worktreeFinisher.finishFromChat(main, "feat/m");
  // 後片付けがなくても、すぐ済ませる手順で済んだことを頼んだウィンドウなしで知らせる（画面はメインのウィンドウに「消しました」を出す）
  assert.deepEqual(cleanups, [["removed", null]]);
  assert.match(text, /取り込み済み（ローカル（main））のワークツリー（ブランチ feat\/m）を片付けました。/);
  assert.match(text, /チャット 1 件は、次から本体で動きます/);
  assert.equal((await noticesOf(ctx, main)).at(-1), text);
  assert.equal(store.chats.get(wtChat)?.worktree_path, null);
  assert.equal(fs.existsSync(wt), false);
  assert.equal(execFileSync("git", ["branch", "--list", "feat/m"], { cwd: repo }).toString().trim(), "");
  assert.deepEqual(store.trash.list(project.id).map((item) => item.label), ["ワークツリー feat/m"]);
});

test("AI の後始末: 消えたあとで控えを合わせられなくても、できなかったとは書かず、ブランチの戻し方を添える", async () => {
  const ctx = setup();
  const { dir: repo, git } = gitRepo({ dir: ctx.project.repo_path, files: { "a.txt": "a\n" } });
  const { chatId, wt } = await worktreeChat(ctx, "feat/gone");
  gitIn(wt)("commit", "-q", "--allow-empty", "-m", "1");
  git("merge", "-q", "feat/gone");
  const main = await mainChat(ctx);
  const next = breakTrashCopyOf(repo, ["feat/gone"]);
  const text = await ctx.worktreeFinisher.finishFromChat(main, "feat/gone");
  assert.match(text, /ワークツリー（ブランチ feat\/gone）を片付けました。/);
  assert.ok(text.includes(`git branch feat/gone ${next}`), text);
  assert.deepEqual([fs.existsSync(wt), (await chatOf(ctx, chatId)).worktree_path], [false, null]);
});

test("AI の後始末: GitHub で PR がマージ済み（squash でも）なら取り込み済みとし、リモートのブランチも消す。取り込んでいなければゴミ箱に入れたことをはっきり書く", async () => {
  const ctx = setup();
  const { project, store, prFake, worktreeFinisher } = ctx;
  const { dir: repo } = gitRepo({ dir: project.repo_path, files: { "a.txt": "a\n" } });
  const remote = bareRemote();
  gitIn(repo)("remote", "add", "origin", remote);
  const { wt } = await worktreeChat(ctx, "feat/gh");
  fs.writeFileSync(path.join(wt, "g.txt"), "g\n");
  gitIn(wt)("add", "g.txt");
  gitIn(wt)("commit", "-q", "-m", "g");
  gitIn(wt)("push", "-q", "-u", "origin", "feat/gh");
  prFake.merged["feat/gh"] = { number: 12, url: "https://github.com/o/r/pull/12", head_sha: gitIn(wt)("rev-parse", "HEAD").trim() };
  const main = await mainChat(ctx);
  const cleanups: (string | null)[] = [];
  onTestFinished(ctx.bus.subscribe((e) => void (e.type === "worktree_cleanup" && e.path === wt && cleanups.push(e.window_id))));
  const text = await worktreeFinisher.finishFromChat(main, "feat/gh", true);
  assert.match(text, /取り込み済み（GitHub の PR #12）/);
  // GitHub 側のブランチは後片付けで裏で消す（AI の答えには結果を入れない）
  assert.match(text, /GitHub 側のブランチ（origin\/feat\/gh）も裏で消します。/);
  await until(() => execFileSync("git", ["ls-remote", "--heads", remote, "feat/gh"]).toString().trim() === "");
  // 頼んだウィンドウはないので、後片付けの知らせは window_id: null（画面はメインのウィンドウに出す）
  await until(() => cleanups.length >= 2);
  assert.ok(cleanups.every((id) => id === null));
  assert.deepEqual(store.trash.list(project.id).map((item) => item.label), ["ワークツリー feat/gh"]);

  // PR のあとに手元でコミットを足していたら取り込み済みにしない（控えに入れ、リモートのブランチは残す）
  const { wt: wt2 } = await worktreeChat(ctx, "feat/more");
  gitIn(wt2)("commit", "-q", "--allow-empty", "-m", "1");
  gitIn(wt2)("push", "-q", "-u", "origin", "feat/more");
  prFake.merged["feat/more"] = { number: 13, url: "u", head_sha: gitIn(wt2)("rev-parse", "HEAD").trim() };
  gitIn(wt2)("commit", "-q", "--allow-empty", "-m", "2");
  gitIn(wt2)("push", "-q", "origin", "feat/more");
  const more = await worktreeFinisher.finishFromChat(main, "feat/more", true);
  assert.match(more, /取り込んでいないコミット 2 個をゴミ箱に入れて消しました。\nフォルダは、コミットしていない変更・無視しているファイル（.env など）ごと、3 日間は Kickoff のゴミ箱から戻せます。/);
  assert.match(more, /GitHub 側のブランチには触っていません（PR #13 のマージのあとに足されたコミットがあるので、消せません）。$/);
  assert.notEqual(execFileSync("git", ["ls-remote", "--heads", remote, "feat/more"]).toString().trim(), "");
  const item = store.trash.list(project.id).find((i) => i.label.startsWith("ワークツリー feat/more"))!;
  assert.equal(item.kind, "worktree");
  assert.equal(item.by_chat_id, main);
});

test("squash でマージ済みのブランチをリモートごと消し、git が掃除したあとでも、ゴミ箱から同じコミットに戻せる", async () => {
  const ctx = setup();
  const { api, project, prFake, store, worktreeFinisher } = ctx;
  const { dir: repo, git } = gitRepo({ dir: project.repo_path, files: { "a.txt": "a\n" } });
  const remote = bareRemote();
  git("remote", "add", "origin", remote);
  const { wt } = await worktreeChat(ctx, "feat/gc");
  gitIn(wt)("commit", "-q", "--allow-empty", "-m", "squash されたコミット");
  const tip = gitIn(wt)("rev-parse", "HEAD").trim();
  gitIn(wt)("push", "-q", "-u", "origin", "feat/gc");
  prFake.merged["feat/gc"] = { number: 15, url: "u", head_sha: tip };
  await worktreeFinisher.finishFromChat(await mainChat(ctx), "feat/gc", true);
  await until(() => gitIn(remote)("branch", "--list", "feat/gc").trim() === "");
  await until(() => git("for-each-ref", "refs/remotes/origin/feat/gc").trim() === "");
  git("reflog", "expire", "--expire=now", "--all");
  git("gc", "-q", "--prune=now");
  const [item] = store.trash.list(project.id);
  assert.equal((await api("POST /api/trash/:itemId/restore", { params: { itemId: item.id }, body: {} })).status, 200);
  assert.equal(gitIn(repo)("rev-parse", "feat/gc").trim(), tip);
  assert.equal(gitIn(wt)("rev-parse", "HEAD").trim(), tip);
});

test("AI の後始末: リモートの名前に / があっても、追いかけている先のリモートのブランチを消す（最初の / で割らない）", async () => {
  const ctx = setup();
  const { project, prFake, worktreeFinisher } = ctx;
  const { dir: repo } = gitRepo({ dir: project.repo_path, files: { "a.txt": "a\n" } });
  const remote = bareRemote();
  gitIn(repo)("remote", "add", "my/fork", remote);
  const { wt } = await worktreeChat(ctx, "feat/slash");
  gitIn(wt)("commit", "-q", "--allow-empty", "-m", "s");
  gitIn(wt)("push", "-q", "-u", "my/fork", "feat/slash");
  prFake.merged["feat/slash"] = { number: 14, url: "u", head_sha: gitIn(wt)("rev-parse", "HEAD").trim() };
  const text = await worktreeFinisher.finishFromChat(await mainChat(ctx), "feat/slash", true);
  assert.match(text, /GitHub 側のブランチ（my\/fork\/feat\/slash）も裏で消します/);
  await until(() => execFileSync("git", ["ls-remote", "--heads", remote, "feat/slash"]).toString().trim() === "");
});

test("AI の後始末: 頼まれなければ、PR がマージ済みでも GitHub 側は残す。頼まれても、追いかけ先が develop の feat で消すのは feat だけ", async () => {
  const ctx = setup();
  const { project, prFake, worktreeFinisher } = ctx;
  const { git } = gitRepo({ dir: project.repo_path, files: { "a.txt": "a\n" } });
  const remote = bareRemote();
  const upstream = bareRemote();
  git("remote", "add", "origin", remote);
  git("remote", "add", "upstream", upstream);
  for (const name of ["origin", "upstream"]) git("push", "-q", name, "main:develop");
  git("fetch", "-q", "--all");
  const main = await mainChat(ctx);
  const heads = (dir: string) => gitIn(dir)("for-each-ref", "--format=%(refname:short)", "refs/heads").trim().split("\n");
  /** 追いかけ先が tracking のまま、origin の同じ名前へプッシュして PR をマージしたワークツリー */
  const merged = async (branch: string, tracking: string, number: number) => {
    const { wt } = await worktreeChat(ctx, branch);
    gitIn(wt)("commit", "-q", "--allow-empty", "-m", branch);
    gitIn(wt)("push", "-q", "origin", branch);
    git("branch", "-q", `--set-upstream-to=${tracking}`, branch);
    prFake.merged[branch] = { number, url: "u", head_sha: gitIn(wt)("rev-parse", "HEAD").trim() };
  };
  await merged("feat/keep", "origin/develop", 1);
  await merged("feat/crossed", "origin/develop", 2);
  await merged("feat/other", "upstream/develop", 3);
  // develop の PR もマージ済み（main へ）。それでも相手にしない
  prFake.merged.develop = { number: 9, url: "u", head_sha: git("rev-parse", "main").trim() };

  assert.match(await worktreeFinisher.finishFromChat(main, "feat/keep"), /GitHub 側のブランチには触っていません。$/);
  for (const [branch, tracking] of [["feat/crossed", "origin/develop"], ["feat/other", "upstream/develop"]]) {
    const text = await worktreeFinisher.finishFromChat(main, branch, true);
    assert.ok(text.includes(`GitHub 側のブランチ（origin/${branch}）も裏で消します`), text);
    assert.ok(text.includes(`「${tracking}」は消しません`), text);
  }
  await until(() => ctx.worktreeCleanups.count() === 0);
  assert.deepEqual(heads(remote), ["develop", "feat/keep"]);
  assert.deepEqual(heads(upstream), ["develop"]);
});

test("予約した後始末で GitHub に確かめている間に作業が始まったら、予約を残して待ち、終わってから消す。ブランチが替わっていたら GitHub 側は消さない", async () => {
  const ctx = setup();
  const { api, project, prFake, provider, runner, store, worktreeFinisher } = ctx;
  const { git } = gitRepo({ dir: project.repo_path, files: { "a.txt": "a\n" } });
  const remote = bareRemote();
  git("remote", "add", "origin", remote);
  const { chatId, wt } = await worktreeChat(ctx, "feat/wait");
  const second = await sendAndWait(ctx, { projectId: project.id, text: "同じワークツリーで", body: { worktree_path: wt } });
  gitIn(wt)("commit", "-q", "--allow-empty", "-m", "w");
  gitIn(wt)("push", "-q", "-u", "origin", "feat/wait");
  prFake.merged["feat/wait"] = { number: 21, url: "u", head_sha: gitIn(wt)("rev-parse", "HEAD").trim() };
  const release = provider.hold();
  await api("POST /api/chats/:chatId/messages", { params: { chatId }, body: { text: "片付けて" } });
  await until(() => isBusy(ctx, chatId));
  // 予約を試した結果（wait = まだ片付けられないので、予約を残した）
  const tried: string[] = [];
  const reserve = runner.reserveAtTurnEnd.bind(runner);
  runner.reserveAtTurnEnd = (id, task) =>
    reserve(id, {
      ...task,
      run: async (done) => {
        const result = await task.run(done);
        tried.push(result);
        return result;
      },
    });
  let asked = 0;
  let releaseSecond = () => {};
  prFake.onRemoteCheck = async () => {
    if (++asked > 1) return;
    releaseSecond = provider.hold();
    await api("POST /api/chats/:chatId/messages", { params: { chatId: second }, body: { text: "割り込む作業" } });
    await until(() => isBusy(ctx, second));
  };
  assert.match(await worktreeFinisher.finishFromChat(chatId, undefined, true), /片付けるときに確かめ、PR がマージ済みで消してよいときだけ消します/);
  release();
  await until(() => tried.length > 0);
  assert.deepEqual([tried, asked], [["wait"], 1]);
  assert.equal(store.chats.get(chatId)?.worktree_path, wt, "割り込んだ作業が終わるまで消さない");
  assert.ok(fs.existsSync(wt));
  releaseSecond();
  await until(() => store.chats.get(chatId)?.worktree_path === null);
  assert.equal(asked, 2, "割り込んだ作業のあとで確かめ直す");
  await until(() => gitIn(remote)("branch", "--list", "feat/wait").trim() === "");

  const { wt: wt2 } = await worktreeChat(ctx, "feat/switch");
  gitIn(wt2)("commit", "-q", "--allow-empty", "-m", "s");
  gitIn(wt2)("push", "-q", "-u", "origin", "feat/switch");
  prFake.merged["feat/switch"] = { number: 22, url: "u", head_sha: gitIn(wt2)("rev-parse", "HEAD").trim() };
  prFake.onRemoteCheck = async () => void gitIn(wt2)("checkout", "-q", "-b", "feat/next");
  const text = await worktreeFinisher.finishFromChat(await mainChat(ctx), "feat/switch", true);
  assert.match(text, /確かめている間に、ワークツリーのブランチが替わりました/);
  await until(() => ctx.worktreeCleanups.count() === 0);
  assert.notEqual(gitIn(remote)("branch", "--list", "feat/switch").trim(), "");
});

test("ディスクが外れているかもしれないワークツリーは、画面・AI のどちらからも片付けられず、記録もブランチも残る（ロックが付いていても）", async () => {
  const ctx = setup();
  const { api, project, store, worktreeFinisher } = ctx;
  const { dir: repo, git } = gitRepo({ dir: project.repo_path, files: { "a.txt": "a\n" } });
  const { wt } = await worktreeChat(ctx, "feat/disk");
  const main = await mainChat(ctx);
  const gone = moveToMissingDisk(wt);
  const refused = async () => {
    const res = await api("POST /api/projects/:projectId/git/worktrees/remove", { params: { projectId: project.id }, body: { path: gone, force: true, delete_branch: true } });
    assert.equal(res.status, 400);
    return errorOf(res);
  };
  assert.match(await refused(), /ディスク「kickoff-test-no-disk」が見えません/);
  // AI に「作業中のチャットがある」とは伝えない
  await assert.rejects(worktreeFinisher.finishFromChat(main, "feat/disk"), /ディスク「kickoff-test-no-disk」が見えません/);
  git("worktree", "lock", gone);
  assert.match(await refused(), /ディスク「kickoff-test-no-disk」が見えません/);
  assert.match(gitIn(repo)("worktree", "list", "--porcelain"), /branch refs\/heads\/feat\/disk/);
  assert.notEqual(git("branch", "--list", "feat/disk").trim(), "");
  assert.deepEqual(store.trash.list(project.id), []);
});

test("AI の後始末（ワークツリー自身のチャットから）: 予約して作業の終わりに消し、送信待ちは止めておく。ほかのワークツリーのチャットからは消せない", async () => {
  const ctx = setup();
  const { call, api, project, store, provider, worktreeFinisher } = ctx;
  gitRepo({ dir: project.repo_path, files: { "a.txt": "a\n" } });
  const { chatId, wt } = await worktreeChat(ctx, "feat/self");
  const { chatId: otherChat } = await worktreeChat(ctx, "feat/other");
  await assert.rejects(worktreeFinisher.finishFromChat(otherChat, "feat/self"), /ほかのワークツリーのチャットからは消せません/);
  // 本体のチャットからは、作業中のチャットがあれば断る（待たない）
  const main = await mainChat(ctx);
  const release = provider.hold();
  await api("POST /api/chats/:chatId/messages", { params: { chatId: chatId }, body: { text: "実装して" } });
  await until(() => isBusy(ctx, chatId));
  await assert.rejects(worktreeFinisher.finishFromChat(main, "feat/self"), /作業中のチャットがあるので消せません/);
  // 自分のワークツリー: 予約だけして、作業中は消さない
  const text = await worktreeFinisher.finishFromChat(chatId, undefined);
  assert.match(text, /予約しました。このチャットの作業が終わったら/);
  assert.match(text, /失うものはありません/);
  assert.equal((await call("POST", `/api/chats/${chatId}/messages`, { text: "次の指示", when: "later" })).body.result, "queued");
  assert.ok(fs.existsSync(wt));
  release();
  await until(() => store.chats.get(chatId)?.worktree_path === null);
  assert.equal(fs.existsSync(wt), false);
  // 頼んだチャット自身にも本体に戻した区切りを置き、そのあとに結果のお知らせ
  assert.deepEqual((await moves(ctx, chatId)).map((m) => [m.reason, m.backed_up]), [["worktree_finished", undefined]]);
  assert.match((await noticesOf(ctx, chatId)).at(-1) ?? "", /ワークツリー（ブランチ feat\/self）を片付けました/);
  // 送信待ちは止めたまま（本体で勝手に動かない）
  const { queue } = await liveOf(ctx, chatId);
  assert.equal(queue.paused, true);
  assert.equal(queue.messages.length, 1);
  assert.equal(await isBusy(ctx, chatId), false);
});
