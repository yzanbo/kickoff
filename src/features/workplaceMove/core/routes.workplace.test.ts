// 画面からチャットの作業場所を移す API
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { onTestFinished, test, vi } from "vitest";
import type { WorkplaceMoveCheck } from "@shared/workplaceMove/types";
import { setup, until } from "@/app/core/testing/testServer";
import { addSubmodule, commitFile, gitIn, gitRepo } from "@/foundation/core/testing/gitRepo";
import { chatOf, eventsOf, isBusy, sendAndWait, untilIdle } from "@/features/chat/core/testing";
import { mainChat as mainChatWith } from "@/features/workplaceMove/core/testing";

type Ctx = ReturnType<typeof setup>;

/** 本体に Git の最初のコミット（a.txt・b.txt）を作り、本体で 1 回話したチャットを返す */
const mainChat = (ctx: Ctx) => mainChatWith(ctx, { "a.txt": "a\n", "b.txt": "b\n" });

const boundaryOf = async (ctx: Ctx, chatId: number) => {
  const e = (await eventsOf(ctx, chatId)).findLast((x) => x.type === "workplace_moved");
  return e?.type === "workplace_moved" ? e.data : null;
};

test("新しいワークツリーへ移す: いまのコミットから作り、変更を持っていく（ステージしたかも保つ・まだ Git にないファイルも）。区切りは利用者が移した印で、移した先のブランチを書く", async () => {
  const ctx = setup({ features: ["workplaceMove", "terminal", "worktrees"] });
  const { api, project } = ctx;
  const chatId = await mainChat(ctx);
  const git = gitIn(project.repo_path);
  fs.writeFileSync(path.join(project.repo_path, "a.txt"), "a changed\n");
  git("add", "a.txt");
  fs.writeFileSync(path.join(project.repo_path, "b.txt"), "b changed\n");
  fs.writeFileSync(path.join(project.repo_path, "new.txt"), "new\n");

  const check: WorkplaceMoveCheck = (await api("GET /api/chats/:chatId/workplace", { params: { chatId: chatId } })).body;
  assert.deepEqual([...check.changes].sort(), ["a.txt", "b.txt", "new.txt"]);
  assert.equal(check.blocked, null);

  const res = await api("POST /api/chats/:chatId/workplace", { params: { chatId: chatId }, body: { worktree_path: null, new_worktree_branch: "feat/move", carry: true } });
  assert.equal(res.status, 200);
  const wt = res.body.chat.worktree_path as string;
  assert.ok(wt.endsWith("feat-move"));
  assert.equal(res.body.chat.branch, "feat/move");
  // 持っていった変更は新しいワークツリーにあり、元の場所からは消える
  assert.equal(fs.readFileSync(path.join(wt, "a.txt"), "utf8"), "a changed\n");
  assert.equal(fs.readFileSync(path.join(wt, "new.txt"), "utf8"), "new\n");
  assert.equal(gitIn(wt)("diff", "--cached", "--name-only").trim(), "a.txt");
  assert.equal(git("status", "--porcelain").trim(), "");
  // stash の一覧に持っていった跡を残さない
  assert.equal(git("stash", "list").trim(), "");
  const data = await boundaryOf(ctx, chatId);
  assert.deepEqual([data?.reason, data?.carried, data?.from.worktree_path, data?.to.worktree_path, data?.to.branch], ["user", true, null, wt, "feat/move"]);
  assert.equal((await chatOf(ctx, chatId)).session_id, "moved-1");
});

test("いまあるワークツリー・本体へ移す: 変更は持っていかず元の場所に残る。同じ場所・持っていく指定・作業中・実行環境を整えるチャットは断る", async () => {
  const ctx = setup({ features: ["workplaceMove", "terminal", "worktrees"] });
  const { call, api, project, store } = ctx;
  const chatId = await mainChat(ctx);
  const list = (await api("POST /api/projects/:projectId/git/worktrees", { params: { projectId: project.id }, body: { branch: "feat/x" } })).body as { path: string; main: boolean }[];
  const wt = list.find((w) => !w.main)!.path;
  fs.writeFileSync(path.join(project.repo_path, "a.txt"), "dirty\n");

  assert.equal((await api("POST /api/chats/:chatId/workplace", { params: { chatId: chatId }, body: { worktree_path: null } })).status, 400);
  assert.equal((await api("POST /api/chats/:chatId/workplace", { params: { chatId: chatId }, body: { worktree_path: wt, carry: true } })).status, 400);
  const moved = await api("POST /api/chats/:chatId/workplace", { params: { chatId: chatId }, body: { worktree_path: wt } });
  assert.equal(moved.body.chat.worktree_path, wt);
  assert.equal(fs.readFileSync(path.join(project.repo_path, "a.txt"), "utf8"), "dirty\n");
  assert.equal((await boundaryOf(ctx, chatId))?.carried, undefined);
  // 本体へ戻す
  const back = await api("POST /api/chats/:chatId/workplace", { params: { chatId: chatId }, body: { worktree_path: null } });
  assert.equal(back.body.chat.worktree_path, null);
  assert.equal((await eventsOf(ctx, chatId)).filter((e) => e.type === "workplace_moved").length, 2);

  // 作業中は 409
  const release = ctx.provider.hold();
  await api("POST /api/chats/:chatId/messages", { params: { chatId: chatId }, body: { text: "続き" } });
  await until(() => isBusy(ctx, chatId));
  assert.equal((await api("POST /api/chats/:chatId/workplace", { params: { chatId: chatId }, body: { worktree_path: wt } })).status, 409);
  release();
  await untilIdle(ctx, chatId);

  // 実行環境を整えるチャット
  const setupChat = store.chats.create({ project_id: project.id, provider: "claude", title: "整える", status: "completed", worktree_path: wt, untracked_only: true });
  const blocked = await call("POST", `/api/chats/${setupChat.id}/workplace`, { worktree_path: null });
  assert.equal(blocked.status, 400);
  assert.match(blocked.body.error, /実行環境を整えるチャット/);
  assert.match((await call("GET", `/api/chats/${setupChat.id}/workplace`)).body.blocked, /実行環境を整える/);
});

test("会話を写せなければ移さない（G6）: 作ったワークツリーを消し、持っていった変更を元の場所に戻す", async () => {
  const ctx = setup({ features: ["workplaceMove", "terminal", "worktrees"] });
  const { call, project, provider } = ctx;
  const chatId = await mainChat(ctx);
  fs.writeFileSync(path.join(project.repo_path, "a.txt"), "keep me\n");
  provider.copyError = "壊れています";
  const res = await call("POST", `/api/chats/${chatId}/workplace`, { worktree_path: null, new_worktree_branch: "feat/fail", carry: true });
  assert.equal(res.status, 400);
  assert.match(res.body.error, /会話を新しいセッションに写せなかった/);
  assert.equal((await chatOf(ctx, chatId)).worktree_path, null);
  assert.equal(fs.readFileSync(path.join(project.repo_path, "a.txt"), "utf8"), "keep me\n");
  const git = gitIn(project.repo_path);
  assert.equal(git("branch", "--list", "feat/fail").trim(), "");
  assert.equal(git("stash", "list").trim(), "");
  assert.equal((await boundaryOf(ctx, chatId)), null);
});

test("移すのに失敗し、変更を元の場所へも戻せないとき（その間に同じファイルを書き換えられた）は、退避を残し、エラーと会話の両方で知らせる", async () => {
  const ctx = setup({ features: ["workplaceMove", "terminal", "worktrees"] });
  const { call, project, provider } = ctx;
  const chatId = await mainChat(ctx);
  const file = path.join(project.repo_path, "a.txt");
  fs.writeFileSync(file, "mine\n");
  provider.onCopy = () => fs.writeFileSync(file, "ほかのチャットの変更\n");
  provider.copyError = "壊れています";
  const res = await call("POST", `/api/chats/${chatId}/workplace`, { worktree_path: null, new_worktree_branch: "feat/fail", carry: true });
  assert.equal(res.status, 400);
  assert.match(res.body.error, /会話を新しいセッションに写せなかった[\s\S]*元の場所へ戻せませんでした[\s\S]*退避「kickoff-carry-[^」]+」に残してあります。戻らなかったファイル: a\.txt/);
  assert.equal(fs.readFileSync(file, "utf8"), "ほかのチャットの変更\n", "書き換えられたファイルは触らない");
  const git = gitIn(project.repo_path);
  assert.equal(git("show", "stash@{0}:a.txt"), "mine\n");
  assert.notEqual(git("branch", "--list", "feat/fail").trim(), "", "戻せなかった変更が入っているワークツリーは消さない");
  assert.match(res.body.error, /移すために作ったワークツリー（feat\/fail）も残しました/);
  const notices = (await eventsOf(ctx, chatId)).flatMap((e) => (e.type === "notice" ? [e.data.message] : []));
  assert.equal(notices.filter((m) => m.includes("元の場所へ戻せませんでした")).length, 1);
});

test("元の場所へ戻すときに、その間のコミットとぶつかったら、ぶつかったまま残ったファイルの名前も知らせる", async () => {
  const ctx = setup({ features: ["workplaceMove", "terminal", "worktrees"] });
  const { call, project, provider } = ctx;
  const chatId = await mainChat(ctx);
  fs.writeFileSync(path.join(project.repo_path, "a.txt"), "mine\n");
  provider.onCopy = () => commitFile(project.repo_path, "a.txt", "ほかのチャットのコミット\n", "ほか");
  provider.copyError = "壊れています";
  const res = await call("POST", `/api/chats/${chatId}/workplace`, { worktree_path: null, new_worktree_branch: "feat/fail", carry: true });
  assert.equal(res.status, 400);
  assert.match(res.body.error, /残してあります。元の場所でぶつかったまま残っているファイル: a\.txt（/);
  assert.equal(gitIn(project.repo_path)("show", "stash@{0}:a.txt"), "mine\n");
});

test("サブモジュールの中の変更は持っていかず、移す前の確かめと区切りに、元の場所に残したことを出す", async () => {
  const ctx = setup({ features: ["workplaceMove", "terminal", "worktrees"] });
  const { api, project } = ctx;
  const chatId = await mainChat(ctx);
  const sub = addSubmodule(project.repo_path, "sub");
  fs.writeFileSync(path.join(sub.dir, "in.txt"), "changed\n");
  fs.writeFileSync(path.join(project.repo_path, "a.txt"), "a changed\n");
  const check = (await api("GET /api/chats/:chatId/workplace", { params: { chatId } })).body;
  assert.deepEqual([check.changes, check.submodules], [["a.txt"], ["sub"]]);
  const res = await api("POST /api/chats/:chatId/workplace", { params: { chatId }, body: { worktree_path: null, new_worktree_branch: "feat/sub", carry: true } });
  assert.equal(res.status, 200);
  const data = await boundaryOf(ctx, chatId);
  assert.deepEqual([data?.carried, data?.carry, data?.submodules_left], [true, undefined, ["sub"]]);
  assert.equal(fs.readFileSync(path.join(sub.dir, "in.txt"), "utf8"), "changed\n");
});

test("変更を退避に入れる途中で失敗し、元の場所へ戻しきれないときも、どの退避に残っているかを、エラーと会話の両方で知らせる", async () => {
  const ctx = setup({ features: ["workplaceMove", "terminal", "worktrees"] });
  const { call, project } = ctx;
  const chatId = await mainChat(ctx);
  const git = gitIn(project.repo_path);
  // b.txt はロックしていて外せない。a.txt は、変更した中身を書こうとすると失敗する
  fs.writeFileSync(path.join(project.repo_path, "a.txt"), "mine\n");
  const locked = path.join(project.repo_path, "b.txt");
  fs.writeFileSync(locked, "locked\n");
  execFileSync("chflags", ["uchg", locked]);
  onTestFinished(() => void execFileSync("chflags", ["nouchg", locked]));
  fs.writeFileSync(path.join(project.repo_path, ".git/info/attributes"), "a.txt filter=broken\n");
  git("config", "filter.broken.clean", "cat");
  git("config", "filter.broken.smudge", "sh -c 'grep -q mine && exit 1; echo a'");
  git("config", "filter.broken.required", "true");
  const res = await call("POST", `/api/chats/${chatId}/workplace`, { worktree_path: null, new_worktree_branch: "feat/half", carry: true });
  assert.equal(res.status, 400);
  assert.match(res.body.error, /持っていけなかったので、作業場所を移しませんでした[\s\S]*退避「kickoff-carry-[^」]+」に残してあります。戻らなかったファイル: a\.txt/);
  assert.equal(git("show", "stash@{0}:a.txt"), "mine\n");
  assert.notEqual(git("branch", "--list", "feat/half").trim(), "");
  const notices = (await eventsOf(ctx, chatId)).flatMap((e) => (e.type === "notice" ? [e.data.message] : []));
  assert.equal(notices.filter((m) => m.includes("元の場所へ戻せませんでした")).length, 1);
});

test("移す前の会話が AI の側にもうなければ、記録を引き継いだ新しい会話で移す（本体があるか分からないときは移さない）", async () => {
  const ctx = setup({ features: ["workplaceMove", "terminal", "worktrees"] });
  const { call, project, provider } = ctx;
  const chatId = await mainChat(ctx);
  provider.gone.add((await chatOf(ctx, chatId)).session_id!);
  // 本体があるか確かめられないときは、いままでどおり移さない
  const { sessionExists } = provider;
  provider.sessionExists = async () => null;
  assert.equal((await call("POST", `/api/chats/${chatId}/workplace`, { worktree_path: null, new_worktree_branch: "feat/unknown" })).status, 400);
  assert.equal(gitIn(project.repo_path)("branch", "--list", "feat/unknown").trim(), "");

  provider.sessionExists = sessionExists;
  assert.equal((await call("POST", `/api/chats/${chatId}/workplace`, { worktree_path: null, new_worktree_branch: "feat/gone" })).status, 200);
  const chat = await chatOf(ctx, chatId);
  assert.notEqual(chat.worktree_path, null);
  assert.equal(chat.session_id, null);
  assert.match((await boundaryOf(ctx, chatId))?.handoff_context ?? "", /新しい会話で続けます/);
});

test("Git でないプロジェクトは移せない（I4）。移す前の確かめは、元の場所で動いているターミナルを知らせる（Q5）", async () => {
  const ctx = setup({ features: ["workplaceMove", "terminal", "worktrees"] });
  const { call, api, project, store } = ctx;
  const chat = store.chats.create({ project_id: project.id, provider: "claude", title: "t", status: "completed" });
  const check: WorkplaceMoveCheck = (await api("GET /api/chats/:chatId/workplace", { params: { chatId: chat.id } })).body;
  assert.match(check.blocked ?? "", /Git で管理していない/);
  assert.equal((await api("POST /api/chats/:chatId/workplace", { params: { chatId: chat.id }, body: { worktree_path: null, new_worktree_branch: "feat/a" } })).status, 400);

  gitRepo({ dir: project.repo_path, files: { "a.txt": "a\n" } });
  await call("POST", "/api/terminals", { key: "t1", cwd: project.repo_path, cols: 80, rows: 24, owner: "wc:1", start: { command: "npm run dev", env: null }, meta: { project_id: project.id, title: "dev" } });
  const after: WorkplaceMoveCheck = (await api("GET /api/chats/:chatId/workplace", { params: { chatId: chat.id } })).body;
  assert.equal(after.blocked, null);
  assert.deepEqual(after.terminals, [{ title: "dev", command: "npm run dev" }]);
});

test("共通: 作業フォルダが Git の中でも作業場所は移せない（新しいワークツリーも 409）。プロジェクトのワークツリーのチャットを共通へ移すと作業フォルダに付け替わり、ワークツリーは残る", async () => {
  const ctx = setup({ features: ["workplaceMove", "terminal", "worktrees", "groups"] });
  const { api, project, store } = ctx;
  const chatId = await mainChat(ctx);
  // 共通の作業フォルダがプロジェクトのリポジトリの中にある形（ノートの親フォルダが Git の中）
  const work = path.join(project.repo_path, ".common-work");
  fs.mkdirSync(work);
  const common = store.projects.create({ name: "共通", repo_path: work, provider: "claude", kind: "common" });

  // プロジェクトのワークツリー・グループのチャットを共通へ: ワークツリーとグループが外れ、作業フォルダで動く。ワークツリーのフォルダは残る
  const list = (await api("POST /api/projects/:projectId/git/worktrees", { params: { projectId: project.id }, body: { branch: "feat/x" } })).body as { path: string; main: boolean }[];
  const wt = list.find((w) => !w.main)!.path;
  await api("POST /api/chats/:chatId/workplace", { params: { chatId: chatId }, body: { worktree_path: wt } });
  const group = (await api("POST /api/projects/:projectId/groups", { params: { projectId: project.id }, body: { name: "g" } })).body;
  store.chats.setGroup(chatId, group.id);
  const moved = await api("POST /api/chats/:chatId/move", { params: { chatId: chatId }, body: { project_id: common.id } });
  assert.equal(moved.status, 200);
  assert.deepEqual([moved.body.project_id, moved.body.worktree_path, moved.body.group_id], [common.id, null, null]);
  assert.ok(fs.existsSync(wt));
  const data = await boundaryOf(ctx, chatId);
  assert.deepEqual([data?.from.dir, data?.to.dir], [wt, work]);

  // 共通のチャットは作業場所を移せない（確かめに理由、移すのは 409）
  const check: WorkplaceMoveCheck = (await api("GET /api/chats/:chatId/workplace", { params: { chatId: chatId } })).body;
  assert.match(check.blocked ?? "", /共通のチャットは Git で管理しないフォルダで動く/);
  for (const body of [{ worktree_path: null, new_worktree_branch: "feat/common" }, { worktree_path: wt }]) {
    const refused = await api("POST /api/chats/:chatId/workplace", { params: { chatId: chatId }, body });
    assert.equal(refused.status, 409);
  }
  assert.equal(gitIn(project.repo_path)("branch", "--list", "feat/common").trim(), "");

  // 共通からプロジェクトへ戻すと、プロジェクトの本体で動く
  const back = await api("POST /api/chats/:chatId/move", { params: { chatId: chatId }, body: { project_id: project.id } });
  assert.deepEqual([back.body.project_id, back.body.worktree_path], [project.id, null]);
  assert.equal((await boundaryOf(ctx, chatId))?.to.dir, project.repo_path);
});

test("作業場所を移しても会話を続けられない AI（Gemini）: 会話を写さずに新しい会話にし、会話の記録を新しい会話で作業が終わるまで添える", async () => {
  const ctx = setup({ features: ["workplaceMove", "terminal", "worktrees"] });
  const { api, project, provider, store } = ctx;
  gitRepo({ dir: project.repo_path, files: { "a.txt": "a\n" } });
  const chatId = await sendAndWait(ctx, { projectId: project.id, text: "前の作業場所での相談", body: { provider: "gemini" } });
  assert.ok((await chatOf(ctx, chatId)).session_id);
  const copies = provider.copies.length;
  store.chats.update(chatId, { context_window: 1_000_000, context_auto_compact_window: 400_000 });
  const list = (await api("POST /api/projects/:projectId/git/worktrees", { params: { projectId: project.id }, body: { branch: "feat/g" } })).body as { path: string; main: boolean }[];
  const wt = list.find((w) => !w.main)!.path;
  const moved = await api("POST /api/chats/:chatId/workplace", { params: { chatId }, body: { worktree_path: wt } });
  assert.equal(moved.status, 200);
  assert.equal(moved.body.chat.session_id, null);
  assert.deepEqual([moved.body.chat.context_window, moved.body.chat.context_auto_compact_window], [null, null], "前の会話の上限と実測は消す");
  assert.equal(provider.copies.length, copies, "会話は写さない");
  assert.match((await boundaryOf(ctx, chatId))?.handoff_context ?? "", /前の作業場所での相談/);

  await api("POST /api/chats/:chatId/messages", { params: { chatId }, body: { text: "続けて" } });
  await untilIdle(ctx, chatId);
  assert.equal(provider.resumes.at(-1), null, "新しい会話で始める");
  assert.match(provider.lastTurnContext ?? "", /作業場所を移した/);
  assert.match(provider.lastTurnContext ?? "", /新しい会話で続けます。これは Kickoff のチャット .+ の会話の記録です[\s\S]*前の作業場所での相談/);
  await api("POST /api/chats/:chatId/messages", { params: { chatId }, body: { text: "もう一度" } });
  await untilIdle(ctx, chatId);
  assert.doesNotMatch(provider.lastTurnContext ?? "", /会話記録です/, "新しい会話で終わったら添えない");
});

test("プロジェクトのフォルダの外にステージした変更があれば、持っていく前に断る（ワークツリーを作らず、変更も動かさない）", async () => {
  const ctx = setup({ features: ["workplaceMove", "terminal", "worktrees"] });
  const { call, store } = ctx;
  const { dir, git } = gitRepo({ files: { "app/a.txt": "a\n", "other.txt": "o\n" } });
  const app = store.projects.create({ name: "app", repo_path: path.join(dir, "app"), provider: "claude" });
  const chat = store.chats.create({ project_id: app.id, provider: "claude", title: "t", status: "completed" });
  fs.writeFileSync(path.join(dir, "app/a.txt"), "a changed\n");
  fs.writeFileSync(path.join(dir, "other.txt"), "o changed\n");
  git("add", "other.txt");
  const res = await call("POST", `/api/chats/${chat.id}/workplace`, { worktree_path: null, new_worktree_branch: "feat/out", carry: true });
  assert.equal(res.status, 400);
  assert.match(res.body.error, /other\.txt/);
  assert.equal(git("branch", "--list", "feat/out").trim(), "");
  assert.equal(git("diff", "--cached", "--name-only").trim(), "other.txt");
  assert.equal(git("stash", "list").trim(), "");
});

test("移動の書き込みが途中で失敗したら、チャットは元の作業場所・元の会話のまま（消したワークツリーを指さない）。変更も元へ戻す", async () => {
  const ctx = setup({ features: ["workplaceMove", "terminal", "worktrees"] });
  const { call, project, store } = ctx;
  const chatId = await mainChat(ctx);
  fs.writeFileSync(path.join(project.repo_path, "a.txt"), "keep me\n");
  const write = vi.spyOn(store.events, "write").mockImplementation(() => {
    throw new Error("disk full");
  });
  onTestFinished(() => write.mockRestore());
  const res = await call("POST", `/api/chats/${chatId}/workplace`, { worktree_path: null, new_worktree_branch: "feat/fail", carry: true });
  assert.notEqual(res.status, 200);
  const chat = await chatOf(ctx, chatId);
  assert.deepEqual([chat.worktree_path, chat.branch], [null, "main"]);
  assert.equal(fs.readFileSync(path.join(project.repo_path, "a.txt"), "utf8"), "keep me\n");
  assert.equal(gitIn(project.repo_path)("branch", "--list", "feat/fail").trim(), "");
  write.mockRestore();
  // 会話は写し終えているが、乗り換えていないので、元の会話の続きができる
  await ctx.api("POST /api/chats/:chatId/messages", { params: { chatId }, body: { text: "続けて" } });
  await untilIdle(ctx, chatId);
  assert.equal(ctx.provider.resumes.at(-1), chat.session_id);
  assert.equal(chat.session_id, "s1");
});

test("移動を書き終えたあとの知らせが失敗しても、移したことを取り消さない（チャットの指すワークツリーを消さない）", async () => {
  const ctx = setup({ features: ["workplaceMove", "terminal", "worktrees"] });
  const { call, store } = ctx;
  const chatId = await mainChat(ctx);
  const publish = vi.spyOn(store.events, "publish").mockImplementation(() => {
    throw new Error("知らせ先の失敗");
  });
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  onTestFinished(() => {
    publish.mockRestore();
    warn.mockRestore();
  });
  const res = await call("POST", `/api/chats/${chatId}/workplace`, { worktree_path: null, new_worktree_branch: "feat/kept" });
  assert.equal(res.status, 200);
  assert.ok(fs.existsSync(res.body.chat.worktree_path as string));
  assert.equal((await boundaryOf(ctx, chatId))?.to.branch, "feat/kept");
});

test("ワークツリーを作る間に元の場所でマージが始まったら、変更を持っていかずに断り、作ったワークツリーを消す（マージの相手の中身を失わない）", async () => {
  const ctx = setup({ features: ["workplaceMove", "terminal", "worktrees"] });
  const { call, project } = ctx;
  const chatId = await mainChat(ctx);
  const git = gitIn(project.repo_path);
  git("switch", "-q", "-c", "side");
  commitFile(project.repo_path, "side.txt", "side\n", "side");
  git("switch", "-q", "main");
  fs.writeFileSync(path.join(project.repo_path, "a.txt"), "mine\n");
  // git worktree add が、作り終えるときに走らせる
  const hook = path.join(project.repo_path, ".git/hooks/post-checkout");
  fs.writeFileSync(hook, `#!/bin/sh\nunset GIT_DIR GIT_WORK_TREE GIT_INDEX_FILE\ncd '${project.repo_path}' && git merge -q --no-ff --no-commit side\nexit 0\n`, { mode: 0o755 });
  const res = await call("POST", `/api/chats/${chatId}/workplace`, { worktree_path: null, new_worktree_branch: "feat/late", carry: true });
  assert.equal(res.status, 400);
  assert.match(res.body.error, /移しませんでした（マージの途中なので/);
  assert.equal(fs.readFileSync(path.join(project.repo_path, "a.txt"), "utf8"), "mine\n");
  assert.equal(git("rev-parse", "MERGE_HEAD"), git("rev-parse", "side"));
  assert.deepEqual([git("stash", "list"), git("branch", "--list", "feat/late")], ["", ""]);
});
