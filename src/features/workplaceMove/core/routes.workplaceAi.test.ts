// AI が作業場所を移す予約: move_workplace は予約だけして、作業が最後まで終わったら
// Kickoff が移して続きを送る。送信待ちを止めていれば続きは先頭に入れる、移せなければ知らせて続きは送らない、
// 止めた作業では移さない、画面・スマホ・AI から取り消せる、持っていくときだけ承認を聞く（片付けの予約と重なるときは src/app/core/scenarios/workplaceReservation.test.ts）
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import { setup, until } from "@/app/core/testing/testServer";
import { addSubmodule, gitIn } from "@/foundation/core/testing/gitRepo";
import { allowCarry as allow, busyTurn, continuations, duringMove, mainChat } from "@/features/workplaceMove/core/testing";
import { chatOf, eventsOf, isBusy, liveOf, noticesOf, untilIdle } from "@/features/chat/core/testing";

test("予約は作業中の様子に出し、作業が終わったら新しいワークツリーへ移して続きを送る。続きは送信待ちより先", async () => {
  const ctx = setup({ features: ["workplaceMove", "worktrees"] });
  const { api, provider } = ctx;
  const chatId = await mainChat(ctx);
  const { tools, release } = await busyTurn(ctx, chatId);
  const answer = await tools.move({ to: "new_worktree", branch: "feat/ai", continuation: "feat/ai で a.txt を直す" }, allow);
  assert.match(answer, /予約しました。この作業が最後まで終わったら、Kickoff がこのチャットを新しいワークツリー（feat\/ai）へ移し、続きの指示を送ります/);
  assert.deepEqual((await liveOf(ctx, chatId)).workplace_move, { label: "新しいワークツリー（feat/ai）", new_branch: "feat/ai", base_ref: null, carry: false, continuation: true });
  await api("POST /api/chats/:chatId/messages", { params: { chatId: chatId }, body: { text: "利用者の次の指示", when: "later" } });
  release();
  await until(async () => (await continuations(ctx, chatId)).length === 1 && !(await isBusy(ctx, chatId)) && (await chatOf(ctx, chatId)).status === "completed" && provider.prompts.at(-1) === "利用者の次の指示");
  const chat = await chatOf(ctx, chatId);
  assert.ok(chat.worktree_path?.endsWith("feat-ai"));
  const moved = (await eventsOf(ctx, chatId)).findLast((e) => e.type === "workplace_moved");
  assert.equal(moved?.type === "workplace_moved" ? moved.data.reason : null, "ai");
  // 続き → 送信待ちの順に送る
  const at = provider.prompts.indexOf("feat/ai で a.txt を直す");
  assert.ok(at >= 0 && at < provider.prompts.indexOf("利用者の次の指示"));
  assert.equal((await liveOf(ctx, chatId)).workplace_move, null);
});

test("同じ作業で頼み直すと最後のものだけ残す。画面から取り消すと移さず、お知らせを残す（予約がなければ 409）。AI も取り消せる", async () => {
  const ctx = setup({ features: ["workplaceMove", "worktrees"] });
  const { api } = ctx;
  const chatId = await mainChat(ctx);
  const wt = ((await api("POST /api/projects/:projectId/git/worktrees", { params: { projectId: ctx.project.id }, body: { branch: "feat/x" } })).body as { path: string; main: boolean }[]).find((w) => !w.main)!.path;
  const { tools, release } = await busyTurn(ctx, chatId);
  await tools.move({ to: "new_worktree", branch: "feat/first" }, allow);
  assert.match(await tools.move({ to: "worktree", worktree: "feat/x" }, allow), /前の予約を置き換えて、予約しました/);
  assert.equal((await liveOf(ctx, chatId)).workplace_move!.label, "ワークツリー（feat/x）");
  assert.equal(await tools.cancel(), "作業場所を移す予約を取り消しました。");
  assert.match(await tools.cancel(), /取り消す予約はありません/);
  await tools.move({ to: "worktree", worktree: wt }, allow);
  assert.equal((await api("DELETE /api/chats/:chatId/workplace-move", { params: { chatId: chatId } })).status, 204);
  assert.equal((await api("DELETE /api/chats/:chatId/workplace-move", { params: { chatId: chatId } })).status, 409);
  assert.ok((await noticesOf(ctx, chatId)).some((m) => m === "AI が予約した「ワークツリー（feat/x）へ移る」を取り消しました"));
  release();
  await untilIdle(ctx, chatId);
  assert.equal((await chatOf(ctx, chatId)).worktree_path, null);
});

test("止めた作業では移さず、予約を消して知らせる", async () => {
  const ctx = setup({ features: ["workplaceMove", "worktrees"] });
  const { call } = ctx;
  const chatId = await mainChat(ctx);
  const { tools } = await busyTurn(ctx, chatId);
  await tools.move({ to: "new_worktree", branch: "feat/stop", continuation: "続き" }, allow);
  await call("POST", `/api/chats/${chatId}/cancel`, {});
  await until(async () => !(await isBusy(ctx, chatId)) && (await noticesOf(ctx, chatId)).some((m) => m.includes("作業が最後まで終わらなかったので")));
  assert.equal((await chatOf(ctx, chatId)).worktree_path, null);
  assert.deepEqual((await continuations(ctx, chatId)), []);
  assert.equal(gitIn(ctx.project.repo_path)("branch", "--list", "feat/stop").trim(), "");
});

test("送信待ちを止めていれば、移すが続きは送らずに送信待ちの先頭に入れる（G5）", async () => {
  const ctx = setup({ features: ["workplaceMove", "worktrees"] });
  const { api, provider } = ctx;
  const chatId = await mainChat(ctx);
  const { tools, release } = await busyTurn(ctx, chatId);
  await tools.move({ to: "new_worktree", branch: "feat/paused", continuation: "続きの指示" }, allow);
  await api("POST /api/chats/:chatId/messages", { params: { chatId: chatId }, body: { text: "待っている指示", when: "later" } });
  await api("POST /api/chats/:chatId/queue", { params: { chatId: chatId }, body: { commands: [{ op: "set_paused", paused: true }] } });
  const sent = provider.prompts.length;
  release();
  await until(async () => !(await isBusy(ctx, chatId)) && (await chatOf(ctx, chatId)).worktree_path !== null && (await noticesOf(ctx, chatId)).some((m) => m.includes("送信待ちの先頭")));
  const queue = (await liveOf(ctx, chatId)).queue;
  assert.deepEqual(
    queue.messages.map((m: { text: string; workplace_continuation?: true }) => [m.text, m.workplace_continuation ?? false]),
    [
      ["続きの指示", true],
      ["待っている指示", false],
    ],
  );
  assert.equal(provider.prompts.length, sent);
});

test("移せなければ元のまま、知らせて続きは送らない（G6）", async () => {
  const ctx = setup({ features: ["workplaceMove", "worktrees"] });
  const { provider } = ctx;
  const chatId = await mainChat(ctx);
  const { tools, release } = await busyTurn(ctx, chatId);
  await tools.move({ to: "new_worktree", branch: "feat/broken", continuation: "続き" }, allow);
  provider.copyError = "壊れています";
  release();
  await until(async () => !(await isBusy(ctx, chatId)) && (await noticesOf(ctx, chatId)).some((m) => m.includes("AI が予約した「新しいワークツリー（feat/broken）へ移る」ができませんでした")));
  assert.equal((await chatOf(ctx, chatId)).worktree_path, null);
  assert.deepEqual((await continuations(ctx, chatId)), []);
  assert.equal(gitIn(ctx.project.repo_path)("branch", "--list", "feat/broken").trim(), "");
});

test("ツールの確かめ: 持っていくのは新しいワークツリーだけ・同じ場所は断る。持っていくときだけファイルの一覧で承認を聞き、断られたら予約しない", async () => {
  const ctx = setup({ features: ["workplaceMove", "worktrees"] });
  const { api, project } = ctx;
  const chatId = await mainChat(ctx);
  await api("POST /api/projects/:projectId/git/worktrees", { params: { projectId: project.id }, body: { branch: "feat/y" } });
  const { tools, release } = await busyTurn(ctx, chatId);
  await assert.rejects(tools.move({ to: "worktree", worktree: "feat/y", carry: true }, allow), /新しいワークツリーへ移すときだけ/);
  await assert.rejects(tools.move({ to: "main" }, allow), /いまと同じ作業場所です/);
  await assert.rejects(tools.move({ to: "worktree", worktree: "nope" }, allow), /ワークツリー「nope」が見つかりません。いまあるワークツリー: feat\/y/);
  // 変更がなければ聞かない
  let asked: string[] | null = null;
  await tools.move({ to: "new_worktree", branch: "feat/clean", carry: true }, async (r) => ((asked = r.files), true));
  assert.equal(asked, null);
  // サブモジュールの中の変更は持っていけないので、それだけなら聞かずに、残ることを返す
  const sub = addSubmodule(project.repo_path, "sub");
  fs.writeFileSync(path.join(sub.dir, "in.txt"), "changed\n");
  assert.match(String(await tools.move({ to: "new_worktree", branch: "feat/clean", carry: true }, async (r) => ((asked = r.files), true))), /元の作業場所に残します: sub/);
  assert.equal(asked, null);
  fs.writeFileSync(path.join(project.repo_path, "a.txt"), "changed\n");
  await assert.rejects(
    tools.move({ to: "new_worktree", branch: "feat/carry", carry: true }, async (r) => ((asked = [...r.files, ...r.submodules]), false)),
    /利用者が変更を持っていくのを断った/,
  );
  assert.deepEqual(asked, ["a.txt", "sub"]);
  assert.equal((await liveOf(ctx, chatId)).workplace_move!.carry, false);
  release();
});

test("利用者が取り消したことは AI にも伝える: 作業中で足せればその場で、足せなければ次の指示に一度だけ添える", async () => {
  const ctx = setup({ features: ["workplaceMove", "worktrees"] });
  const { api, provider } = ctx;
  const chatId = await mainChat(ctx);
  // 足せる: いまの作業にその場で足す（次の指示には添えない）
  const first = await busyTurn(ctx, chatId);
  await first.tools.move({ to: "new_worktree", branch: "feat/told" }, allow);
  assert.equal((await api("DELETE /api/chats/:chatId/workplace-move", { params: { chatId: chatId } })).status, 204);
  assert.ok(provider.told.some((t) => t.includes("利用者が、あなたが予約した作業場所の移動（新しいワークツリー（feat/told）へ）を取り消しました")));
  first.release();
  await untilIdle(ctx, chatId);
  await api("POST /api/chats/:chatId/messages", { params: { chatId: chatId }, body: { text: "次" } });
  await until(async () => !(await isBusy(ctx, chatId)) && provider.prompts.at(-1) === "次");
  assert.doesNotMatch(provider.lastTurnContext ?? "", /取り消しました/);

  // 足せない（入力を閉じた）: 新しく動かさず、次の指示の文脈に一度だけ添える
  const second = await busyTurn(ctx, chatId);
  await second.tools.move({ to: "new_worktree", branch: "feat/later" }, allow);
  provider.acceptTell = false;
  const told = provider.told.length;
  assert.equal((await api("DELETE /api/chats/:chatId/workplace-move", { params: { chatId: chatId } })).status, 204);
  assert.equal(provider.told.length, told);
  second.release();
  await untilIdle(ctx, chatId);
  const sent = provider.prompts.length;
  await api("POST /api/chats/:chatId/messages", { params: { chatId: chatId }, body: { text: "その次" } });
  await until(async () => !(await isBusy(ctx, chatId)) && provider.prompts.length === sent + 1);
  assert.match(provider.lastTurnContext ?? "", /新しいワークツリー（feat\/later）へ）を取り消しました/);
  await api("POST /api/chats/:chatId/messages", { params: { chatId: chatId }, body: { text: "さらに次" } });
  await until(async () => !(await isBusy(ctx, chatId)) && provider.prompts.at(-1) === "さらに次");
  assert.doesNotMatch(provider.lastTurnContext ?? "", /取り消しました/);
});

test("用意の間に取り消したら、作りかけのワークツリーを片付けて移さず、続きも送らない。移し始めたあとの取り消しは 409 で、移す", async () => {
  for (const late of [false, true]) {
    const ctx = setup({ features: ["workplaceMove", "worktrees"] });
    const { api, runner } = ctx;
    const chatId = await mainChat(ctx);
    const statuses: Promise<number>[] = [];
    const cancel = () => void statuses.push(api("DELETE /api/chats/:chatId/workplace-move", { params: { chatId } }).then((r) => r.status));
    // 会話を写し始める直前（ワークツリーはもう作ってある）と、その直後に取り消す
    let made = false;
    duringMove(ctx, {
      committing: (id) => {
        made = gitIn(ctx.project.repo_path)("branch", "--list", "feat/mid").trim() !== "";
        if (!late) runner.cancelWorkplaceMove(id);
      },
      committed: () => late && cancel(),
    });
    const { tools, release } = await busyTurn(ctx, chatId);
    await tools.move({ to: "new_worktree", branch: "feat/mid", continuation: "続き" }, allow);
    release();
    await until(async () => !(await isBusy(ctx, chatId)) && (!late || (await continuations(ctx, chatId)).length === 1));
    assert.equal(made, true);
    assert.deepEqual(await Promise.all(statuses), late ? [409] : []);
    assert.equal((await chatOf(ctx, chatId)).worktree_path !== null, late);
    assert.equal(gitIn(ctx.project.repo_path)("branch", "--list", "feat/mid").trim() !== "", late);
    assert.equal((await continuations(ctx, chatId)).length, late ? 1 : 0);
    assert.ok(!(await noticesOf(ctx, chatId)).some((m) => m.includes("できませんでした")));
  }
});

test("用意を始める前に取り消したら、ワークツリーを作り始めない", async () => {
  const ctx = setup({ features: ["workplaceMove", "worktrees"] });
  const chatId = await mainChat(ctx);
  const seen: string[] = [];
  duringMove(ctx, { checking: (id) => (seen.length === 0 && ctx.runner.cancelWorkplaceMove(id), void seen.push("見た")), committing: () => void seen.push("作った") });
  const { tools, release } = await busyTurn(ctx, chatId);
  await tools.move({ to: "new_worktree", branch: "feat/early", continuation: "続き" }, allow);
  release();
  await untilIdle(ctx, chatId);
  assert.deepEqual([seen, (await chatOf(ctx, chatId)).worktree_path, await continuations(ctx, chatId)], [["見た"], null, []]);
});

test("移す先にもういるときも、続きを送る直前の取り消しは受けて、続きを送らない", async () => {
  for (const cancelled of [true, false]) {
    const ctx = setup({ features: ["workplaceMove", "worktrees"] });
    const chatId = await mainChat(ctx);
    const wt = (await ctx.api("POST /api/projects/:projectId/git/worktrees", { params: { projectId: ctx.project.id }, body: { branch: "feat/there" } })).body.find((w) => w.branch === "feat/there")!;
    let asked = 0;
    duringMove(ctx, { committing: (id) => (asked++, cancelled && ctx.runner.cancelWorkplaceMove(id)) });
    const { tools, release } = await busyTurn(ctx, chatId);
    await tools.move({ to: "worktree", worktree: "feat/there", continuation: "続き" }, allow);
    // 作業が終わる前に、ほかの道で同じ所へ移っていた
    ctx.store.chats.write(chatId, { worktree_path: wt.path, branch: "feat/there" });
    release();
    await until(async () => asked === 1 && !(await isBusy(ctx, chatId)) && (cancelled || (await continuations(ctx, chatId)).length === 1));
    assert.deepEqual(await continuations(ctx, chatId), cancelled ? [] : ["続き"]);
  }
});

test("移す先が片付け中で待つ間に頼み直しても、送信待ちを先に送らず、新しいほうへ移ってから続ける", async () => {
  const ctx = setup({ features: ["workplaceMove", "worktrees"] });
  const { api, provider, runner } = ctx;
  const chatId = await mainChat(ctx);
  const wt = (await api("POST /api/projects/:projectId/git/worktrees", { params: { projectId: ctx.project.id }, body: { branch: "feat/before" } })).body.find((w) => w.branch === "feat/before")!;
  const { tools, release } = await busyTurn(ctx, chatId);
  await tools.move({ to: "worktree", worktree: "feat/before" }, allow);
  await api("POST /api/chats/:chatId/messages", { params: { chatId }, body: { text: "利用者の次の指示", when: "later" } });
  const hold = runner.holdWorkplace({ roots: [wt.root], chatIds: [] });
  release();
  await until(() => runner.live(chatId).phase === "settling" && runner.turnEndWork.count() === 0);
  assert.match(await tools.move({ to: "new_worktree", branch: "feat/after", continuation: "続き" }, allow), /前の予約を置き換えて、予約しました/);
  await until(() => provider.prompts.at(-1) === "利用者の次の指示");
  await untilIdle(ctx, chatId);
  hold.release();
  assert.ok((await chatOf(ctx, chatId)).worktree_path?.endsWith("feat-after"));
  assert.ok(provider.prompts.includes("続き") && provider.prompts.indexOf("続き") < provider.prompts.indexOf("利用者の次の指示"));
});

test("足せなかった取り消しの知らせは、次に伝えた発言の頭にも一度だけ添える", async () => {
  const ctx = setup({ features: ["workplaceMove", "worktrees"] });
  const { call, api, provider } = ctx;
  const chatId = await mainChat(ctx);
  const { tools, release } = await busyTurn(ctx, chatId);
  await tools.move({ to: "new_worktree", branch: "feat/tell" }, allow);
  provider.acceptTell = false;
  await api("DELETE /api/chats/:chatId/workplace-move", { params: { chatId: chatId } });
  // 入力がまた受け付けるようになってから、利用者が伝えた発言に添わる
  provider.acceptTell = true;
  assert.equal((await call("POST", `/api/chats/${chatId}/messages`, { text: "ついでに", when: "now" })).body.result, "told");
  assert.match(provider.told.at(-1) ?? "", /取り消しました。[\s\S]*\n\nついでに$/);
  assert.equal((await call("POST", `/api/chats/${chatId}/messages`, { text: "もう一つ", when: "now" })).body.result, "told");
  assert.equal(provider.told.at(-1), "もう一つ");
  release();
  await untilIdle(ctx, chatId);
});
