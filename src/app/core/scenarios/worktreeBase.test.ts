// 機能をまたぐ筋書き: 選んだ元のブランチから作る（新しいチャット・タスクの頼むボタン・作業場所を移す）× 片付けの予約 × 持っていった変更のぶつかり
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import type { WorktreeBase } from "@shared/foundation/worktreeBase";
import { TRASH_KEEP_MS } from "@shared/trash/types";
import { errorOf, setup, until } from "@/app/core/testing/testServer";
import { systemClock } from "@/foundation/core/clock";
import { gitIn } from "@/foundation/core/testing/gitRepo";
import { eventsOf, sendAndWait, untilIdle } from "@/features/chat/core/testing";
import { busyTurn, mainChat } from "@/features/workplaceMove/core/testing";

const CONFLICT = /ぶつかったファイル: a\.txt/;

const local = (branch: string): WorktreeBase => ({ kind: "branch", ref: `refs/heads/${branch}` });

/** 移すと a.txt がぶつかるように、本体に書きかけを置いて移す。chatId のチャットの、移した先のフォルダを返す */
async function moveInConflict({ ctx, dir }: Awaited<ReturnType<typeof setupBase>>, chatId: number, branch = "feat/m"): Promise<string> {
  fs.writeFileSync(path.join(dir, "a.txt"), "mine\n");
  const res = await ctx.api("POST /api/chats/:chatId/workplace", { params: { chatId }, body: { worktree_path: null, new_worktree_branch: branch, new_worktree_base: local("base"), carry: true } });
  assert.equal(res.status, 200);
  return res.body.chat.worktree_path!;
}

/** 本体で 1 回話したチャットと、a.txt を書き換えて b.txt を足した base ブランチ。いまは main */
async function setupBase(opts: Parameters<typeof setup>[0] = {}) {
  const ctx = setup(opts);
  const chatId = await mainChat(ctx);
  const dir = ctx.project.repo_path;
  const git = gitIn(dir);
  git("checkout", "-q", "-b", "base");
  fs.writeFileSync(path.join(dir, "a.txt"), "base\n");
  fs.writeFileSync(path.join(dir, "b.txt"), "base\n");
  git("add", "-A");
  git("commit", "-q", "-m", "base");
  git("checkout", "-q", "main");
  const params = { projectId: ctx.project.id };
  return {
    ...ctx,
    ctx,
    chatId,
    dir,
    git,
    params,
    sha: (ref: string) => git("rev-parse", ref).trim(),
    newChat: (body: { new_worktree_branch: string; new_worktree_base?: WorktreeBase }) => ctx.api("POST /api/projects/:projectId/chats", { params, body: { text: "作って", ...body } }),
    move: (body: { new_worktree_branch: string; new_worktree_base?: WorktreeBase; carry?: boolean }) => ctx.api("POST /api/chats/:chatId/workplace", { params: { chatId }, body: { worktree_path: null, ...body } }),
    say: async (text: string) => {
      await ctx.api("POST /api/chats/:chatId/messages", { params: { chatId }, body: { text } });
      await untilIdle(ctx, chatId);
      return ctx.provider.lastTurnContext ?? "";
    },
  };
}

test("新しいチャットとタスクの頼むボタン: 選んだ元から作り、省けば本体のブランチから作る。様子が食い違えば、チャットを作らずに断る", async () => {
  const { ctx, api, store, project, params, git, sha, newChat } = await setupBase();
  const made = await newChat({ new_worktree_branch: "feat/x", new_worktree_base: local("base") });
  assert.equal(made.status, 201);
  assert.equal(sha("feat/x"), sha("base"));
  await untilIdle(ctx, made.body.id);
  await sendAndWait(ctx, { projectId: project.id, text: "作って", body: { new_worktree_branch: "feat/y" } });
  assert.equal(sha("feat/y"), sha("main"));

  await api("POST /api/projects/:projectId/tasks", { params, body: { name: "続き" } });
  const task = { params: { ...params, number: 1 } };
  await api("PATCH /api/projects/:projectId/tasks/:number", { ...task, body: { state: "impl_waiting", via: "menu" } });
  const asked = await api("POST /api/projects/:projectId/tasks/:number/new-chat", { ...task, body: { text: "実行して", kind: "execute", new_worktree_branch: "task/0001", new_worktree_base: local("base") } });
  assert.equal(asked.status, 201);
  assert.equal(sha("task/0001"), sha("base"));
  await untilIdle(ctx, asked.body.chat.id);

  const before = store.chats.list({ projectId: project.id }).length;
  assert.equal((await newChat({ new_worktree_branch: "gone", new_worktree_base: { kind: "checkout" } })).status, 409);
  git("branch", "other", "main");
  assert.equal((await newChat({ new_worktree_branch: "other", new_worktree_base: local("base") })).status, 409);
  assert.equal((await newChat({ new_worktree_branch: "feat/z", new_worktree_base: { kind: "branch", ref: "base" } })).status, 400);
  assert.equal(store.chats.list({ projectId: project.id }).length, before);
});

test("もうあるブランチの名前で始めるとき、そのワークツリーが片付けの予約済みなら断る（取り出すときも、元を省いたときも）", async () => {
  const { ctx, api, chatId, params, newChat, worktreeFinisher } = await setupBase();
  const wt = (await api("POST /api/projects/:projectId/git/worktrees", { params, body: { branch: "feat/done" } })).body.find((w) => !w.main)!.path;
  await api("POST /api/chats/:chatId/workplace", { params: { chatId }, body: { worktree_path: wt } });
  const { release } = await busyTurn(ctx, chatId);
  assert.match(await worktreeFinisher.finishFromChat(chatId, undefined), /予約しました/);
  for (const new_worktree_base of [{ kind: "checkout" } as const, undefined]) {
    const res = await newChat({ new_worktree_branch: "feat/done", new_worktree_base });
    assert.equal(res.status, 409);
    assert.match(errorOf(res), /片付けを予約している/);
  }
  release();
  await until(() => !fs.existsSync(wt));
});

test("作業場所を移す: 選んだ元から作り、持っていった変更がぶつかっても移す。会話と AI に知らせ、控えを残す", async () => {
  const { ctx, chatId, dir, git, sha, move, say } = await setupBase();
  fs.writeFileSync(path.join(dir, "a.txt"), "staged\n");
  git("add", "a.txt");
  fs.writeFileSync(path.join(dir, "a.txt"), "mine\n");
  fs.writeFileSync(path.join(dir, "b.txt"), "mine\n");
  const res = await move({ new_worktree_branch: "feat/m", new_worktree_base: local("base"), carry: true });
  assert.equal(res.status, 200);
  const wt = res.body.chat.worktree_path!;
  assert.equal(gitIn(wt)("rev-parse", "HEAD").trim(), sha("base"));
  const paths = (files: readonly { path: string }[] | undefined) => files?.map((f) => f.path);
  assert.deepEqual([paths(res.body.carry?.unresolved), paths(res.body.carry?.blocked)], [["a.txt"], ["b.txt"]]);
  assert.match(fs.readFileSync(path.join(wt, "a.txt"), "utf8"), /<<<<<<<[\s\S]*base[\s\S]*mine/);
  assert.equal(fs.readFileSync(path.join(wt, "b.txt"), "utf8"), "base\n");
  // 元の場所からは消え、変更は退避と控えの参照に残る
  assert.equal(git("status", "--porcelain").trim(), "");
  assert.equal(git("stash", "list").trim().split("\n").length, 1);
  assert.equal(git("for-each-ref", "refs/kickoff/carry").trim().split("\n").length, 1);
  const boundary = (await eventsOf(ctx, chatId)).findLast((e) => e.type === "workplace_moved");
  assert.deepEqual(boundary?.type === "workplace_moved" && paths(boundary.data.carry?.unresolved), ["a.txt"]);

  const first = await say("続けて");
  assert.match(first, /ぶつかったファイル: a\.txt/);
  assert.match(first, /入らなかった新しいファイル: b\.txt/);
  // 知らせに書いた取り出し方で、持っていった中身が取り出せる
  const shown = (kind: RegExp, file: string) => git("show", `${kind.exec(first)?.[1]}:${file}`);
  assert.deepEqual(
    [shown(/git show ([0-9a-f]+):</, "a.txt"), shown(/git show ([0-9a-f]+\^2):</, "a.txt"), shown(/git show ([0-9a-f]+\^3):</, "b.txt")],
    ["mine\n", "staged\n", "mine\n"],
  );
  assert.doesNotMatch(await say("もう一度"), /ぶつかったファイル/, "最後まで終わった作業があれば、もう添えない");
});

test("ぶつかったままの場所から、また変更を持って移そうとしたら、ワークツリーを作る前に断る", async () => {
  const { dir, git, move } = await setupBase();
  fs.writeFileSync(path.join(dir, "a.txt"), "mine\n");
  assert.equal((await move({ new_worktree_branch: "feat/m", new_worktree_base: local("base"), carry: true })).status, 200);
  const again = await move({ new_worktree_branch: "feat/n", carry: true });
  assert.equal(again.status, 400);
  assert.match(errorOf(again), /a\.txt/);
  assert.equal(git("branch", "--list", "feat/n").trim(), "");
});

test("移す前の発言へ巻き戻しても、ぶつかりが直っていなければ、もう一度 AI に伝える", async () => {
  const { ctx, chatId, dir, move, say } = await setupBase();
  fs.writeFileSync(path.join(dir, "a.txt"), "mine\n");
  assert.equal((await move({ new_worktree_branch: "feat/m", new_worktree_base: local("base"), carry: true })).status, 200);
  assert.match(await say("続けて"), /ぶつかったファイル: a\.txt/);
  assert.doesNotMatch(await say("もう一度"), /ぶつかったファイル/);
  const first = (await eventsOf(ctx, chatId)).find((e) => e.type === "user")!;
  assert.equal((await ctx.api("POST /api/chats/:chatId/rewind", { params: { chatId }, body: { event_id: first.id, text: "やり直し" } })).status, 200);
  await untilIdle(ctx, chatId);
  assert.match(ctx.provider.lastTurnContext ?? "", /ぶつかったファイル: a\.txt/);
});

test("ぶつかりの知らせは、作業を途中で止めた・コンテキストを消した・AI を替えたあとも続き、最後まで終わるまで添える", async () => {
  const t = await setupBase();
  const { ctx, chatId, say } = t;
  const params = { chatId };
  await moveInConflict(t, chatId);
  /** 送って、終わる前に止める。その作業に添えた知らせを返す */
  const sayAndStop = async (text: string) => {
    const sent = ctx.provider.prompts.length;
    const release = ctx.provider.hold();
    await ctx.api("POST /api/chats/:chatId/messages", { params, body: { text } });
    await until(() => ctx.provider.prompts.length > sent);
    assert.equal((await ctx.api("POST /api/chats/:chatId/cancel", { params })).status, 204);
    release();
    await untilIdle(ctx, chatId);
    return ctx.provider.lastTurnContext ?? "";
  };
  assert.match(await sayAndStop("続けて"), CONFLICT);
  assert.equal((await ctx.api("POST /api/chats/:chatId/clear", { params })).status, 200);
  assert.match(await sayAndStop("消したあと"), CONFLICT);
  const target = "codex" as const;
  const { confirmation } = (await ctx.api("GET /api/chats/:chatId/provider-switch", { params, query: { target } })).body;
  assert.equal((await ctx.api("POST /api/chats/:chatId/provider-switch", { params, body: { target, confirmation } })).status, 200);
  assert.match(await say("替えたあと"), CONFLICT);
  assert.doesNotMatch(await say("もう一度"), CONFLICT);
});

test("ぶつかりを自分で直していれば、知らせは初めから添えない", async () => {
  const t = await setupBase();
  const wt = await moveInConflict(t, t.chatId);
  fs.writeFileSync(path.join(wt, "a.txt"), "both\n");
  gitIn(wt)("add", "a.txt");
  assert.doesNotMatch(await t.say("続けて"), CONFLICT);
});

test("移すと会話を引き継げない AI（Gemini）にも、新しい会話でぶつかりを知らせる", async () => {
  const t = await setupBase();
  const chatId = await sendAndWait(t.ctx, { projectId: t.project.id, text: "相談", body: { provider: "gemini" } });
  await moveInConflict(t, chatId);
  await t.api("POST /api/chats/:chatId/messages", { params: { chatId }, body: { text: "続けて" } });
  await untilIdle(t.ctx, chatId);
  assert.equal(t.provider.resumes.at(-1), null);
  assert.match(t.provider.lastTurnContext ?? "", CONFLICT);
});

test("控えの専用の参照は、ゴミ箱と同じ日数を過ぎたら、ゴミ箱の片付けで消す。履歴の退避は残す", async () => {
  let ahead = 0;
  const now = () => Date.now() + ahead;
  const t = await setupBase({ clock: { ...systemClock, now, iso: () => new Date(now()).toISOString() } });
  await moveInConflict(t, t.chatId);
  const count = (...args: string[]) => t.git(...args).split("\n").filter(Boolean).length;
  const kept = async () => {
    await t.trashBin.sweep();
    return [count("for-each-ref", "refs/kickoff/carry"), count("stash", "list")];
  };
  ahead = TRASH_KEEP_MS - 60_000;
  assert.deepEqual(await kept(), [1, 1]);
  ahead = TRASH_KEEP_MS + 60_000;
  assert.deepEqual(await kept(), [0, 1]);
});
