// 機能をまたぐ筋書き: 新しいワークツリーで始める新しいチャット（chat）× 用意（workplaceMove）× 取りやめて画面へ戻す文（chat_returned_drafts）
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { onTestFinished, test } from "vitest";
import type { NewChatBody } from "@shared/chat/send";
import type { BusEvent } from "@shared/foundation/contract";
import { errorOf, setup, until } from "@/app/core/testing/testServer";
import { chatOf, eventsOf, liveOf, untilPlaced } from "@/features/chat/core/testing";
import { gitIn, gitRepo } from "@/foundation/core/testing/gitRepo";
import { worktreePathFor } from "@/foundation/core/workplace/worktrees";

const SLOW = 20_000;

function prepare() {
  const t = setup({ features: ["workplaceMove", "terminal", "worktrees", "childChats"] });
  gitRepo({ dir: t.project.repo_path, files: { "a.txt": "a\n" } });
  const repo = t.project.repo_path;
  const events: BusEvent[] = [];
  onTestFinished(t.bus.subscribe((e) => void events.push(e)));
  const params = { projectId: t.project.id };
  const send = (body: Partial<NewChatBody> = {}) => t.api("POST /api/projects/:projectId/chats", { params, body: { text: "作って", new_worktree_branch: "feat/x", ...body } });
  const stageOf = (chatId: number) => t.runner.reservationOf(chatId)?.move.stage;
  /** 用意の途中まで進めて、やめる */
  const cancelMaking = async (chatId: number) => {
    await until(() => stageOf(chatId) === "making");
    const { id } = t.runner.reservationOf(chatId)!;
    assert.equal((await t.api("POST /api/chats/:chatId/reservation/cancel", { params: { chatId }, body: { id } })).status, 200);
  };
  const returned = async () => (await t.api("GET /api/returned-drafts")).body;
  const take = async (draftId: number) => (await t.api("POST /api/returned-drafts/:draftId/take", { params: { draftId } })).body.draft;
  return { ...t, repo, git: gitIn(repo), events, params, send, stageOf, cancelMaking, returned, take };
}

test("用意を待たずにチャットを返し、できたらそこで最初の文を送る。用意の間は本体で何も始めない", async () => {
  const t = prepare();
  const made = await t.send();
  assert.deepEqual([made.status, made.body.worktree_path, made.body.status], [201, null, "completed"]);
  assert.equal(t.provider.prompts.length, 0);
  const folder = await untilPlaced(t, made.body.id);
  assert.equal(folder, await worktreePathFor(t.repo, "feat/x"));
  assert.deepEqual([t.provider.lastCwd, t.provider.prompts], [folder, ["作って"]]);
  assert.deepEqual((await eventsOf(t, made.body.id, { types: ["user", "workplace_moved"] })).map((e) => e.type), ["user"]);
});

test("画面から送って［やめる］: 文と選んだ内容を 1 回だけ渡し、空のチャットはゴミ箱へ入れる。戻す知らせは、チャットが消える知らせより先に届く", async () => {
  const t = prepare();
  const { body: chat } = await t.send({ draft_key: "k1", title: "名前", options: { model: "opus" } });
  await t.cancelMaking(chat.id);
  await until(() => t.store.chats.get(chat.id) === undefined, SLOW);
  assert.deepEqual([t.git("branch", "--format=%(refname:short)").trim(), t.provider.prompts], ["main", []]);

  const [draft, ...rest] = await t.returned();
  assert.equal(rest.length, 0);
  assert.deepEqual([draft?.project_id, draft?.chat_id, draft?.body.text], [t.project.id, null, "作って"]);
  const screen = draft!.body.new_chat!;
  assert.deepEqual([screen.from_chat_id, screen.title, screen.new_worktree, screen.worktree_path, screen.provider, screen.options.model], [chat.id, "名前", { branch: "feat/x", base: null }, null, "claude", "opus"]);
  const order = t.events.filter((e) => e.type === "returned_draft" || e.type === "chat_deleted").map((e) => e.type);
  assert.deepEqual(order, ["returned_draft", "chat_deleted"]);

  assert.deepEqual([(await t.take(draft!.id))?.body.text, await t.take(draft!.id), await t.returned()], ["作って", null, []]);
});

test.each(["later", "now"] as const)("待つ間に別の指示を足していたら（%s）、チャットを残し、文はその入力欄へ戻す。足した指示は止めておく", async (when) => {
  const t = prepare();
  const { body: chat } = await t.send({ draft_key: "k1" });
  await until(() => t.stageOf(chat.id) === "making");
  assert.equal((await t.api("POST /api/chats/:chatId/messages", { params: { chatId: chat.id }, body: { text: "終わったらテストも", when } })).status, 200);
  await t.cancelMaking(chat.id);
  await until(() => t.runner.reservationOf(chat.id) === null && !t.runner.isBusy(chat.id), SLOW);
  const { queue } = await liveOf(t, chat.id);
  assert.deepEqual([queue.messages.map((m) => m.text), queue.paused, t.provider.prompts], [["終わったらテストも"], true, []]);
  assert.deepEqual((await t.returned()).map((d) => [d.chat_id, d.body.text, d.body.new_chat]), [[chat.id, "作って", null]]);
  assert.equal((await chatOf(t, chat.id)).worktree_path, null);
});

test("画面から送ったものでなければ、文と選んだ内容は戻さず、入力欄への書きかけだけを救ってもらう。始まらなかったチャットは残さない", async () => {
  const t = prepare();
  const { body: chat } = await t.send();
  await t.cancelMaking(chat.id);
  await until(() => t.store.chats.get(chat.id) === undefined, SLOW);
  const [draft] = await t.returned();
  const { from_chat_id, written_only, title, new_worktree, leftovers } = draft!.body.new_chat!;
  assert.deepEqual([draft?.body.text, from_chat_id, written_only, title, new_worktree, leftovers], ["", chat.id, true, null, null, []]);
});

test("用意の間に人が付けた名前は、取りやめたら戻す", async () => {
  const t = prepare();
  const { body: chat } = await t.send({ draft_key: "k1" });
  await until(() => t.stageOf(chat.id) === "making");
  assert.equal((await t.api("PATCH /api/chats/:chatId", { params: { chatId: chat.id }, body: { title: "付けた名前" } })).status, 200);
  await t.cancelMaking(chat.id);
  await until(() => t.store.chats.get(chat.id) === undefined, SLOW);
  assert.equal((await t.returned())[0]?.body.new_chat?.title, "付けた名前");
});

test("もうあるブランチの用意を途中でやめたら、作りかけのワークツリーだけを消す（次に、半端なまま使わないように）", async () => {
  const t = prepare();
  t.git("branch", "feat/old");
  const { body: chat } = await t.send({ draft_key: "k1", new_worktree_branch: "feat/old" });
  await t.cancelMaking(chat.id);
  await until(() => t.store.chats.get(chat.id) === undefined, SLOW);
  assert.deepEqual([fs.existsSync(await worktreePathFor(t.repo, "feat/old")), t.git("branch", "--list", "feat/old").trim()], [false, "feat/old"]);
  assert.deepEqual((await t.returned())[0]?.body.new_chat?.leftovers, []);
});

test("もうあるブランチを取り出したワークツリーに手が入っていたら、取りやめても残し、場所を知らせる。チャットが消えるなら戻す内容に添え、残るなら会話に出す", async () => {
  const t = prepare();
  t.git("branch", "feat/old");
  t.git("branch", "feat/kept");
  // 取り出しを、取りやめるまで待たせる
  const go = path.join(t.repo, ".git", "go");
  const hook = path.join(t.repo, ".git", "hooks", "post-checkout");
  fs.mkdirSync(path.dirname(hook), { recursive: true });
  fs.writeFileSync(hook, `#!/bin/sh\ntouch started.txt\nuntil [ -e '${go}' ]; do sleep 0.05; done\n`, { mode: 0o755 });
  const left = /もとからあるブランチ「feat\/(old|kept)」.*残しました/;
  // 待つ間に、ほかのものがそこでコミットする
  const written = async (branch: string) => {
    const folder = await worktreePathFor(t.repo, branch);
    await until(() => fs.existsSync(path.join(folder, "started.txt")), SLOW);
    gitIn(folder)("commit", "-q", "--allow-empty", "-m", "ほかの作業");
  };
  const { body: gone } = await t.send({ draft_key: "k1", new_worktree_branch: "feat/old" });
  await written("feat/old");
  await t.cancelMaking(gone.id);
  fs.writeFileSync(go, "");
  await until(() => t.store.chats.get(gone.id) === undefined, SLOW);
  const leftovers = (await t.returned())[0]?.body.new_chat?.leftovers ?? [];
  assert.equal(leftovers.length, 1);
  assert.match(leftovers[0] ?? "", left);

  fs.rmSync(go);
  const { body: kept } = await t.send({ new_worktree_branch: "feat/kept" });
  await until(() => t.stageOf(kept.id) === "making");
  await t.api("POST /api/chats/:chatId/messages", { params: { chatId: kept.id }, body: { text: "終わったらテストも", when: "later" } });
  await written("feat/kept");
  await t.cancelMaking(kept.id);
  fs.writeFileSync(go, "");
  await until(() => t.runner.reservationOf(kept.id) === null && !t.runner.isBusy(kept.id), SLOW);
  const notices = (await eventsOf(t, kept.id, { types: ["notice"] })).flatMap((e) => (e.type === "notice" ? [e.data.message] : []));
  assert.equal(notices.filter((m) => left.test(m)).length, 1);
  assert.equal((await t.returned()).length, 1, "残ったチャットの分は、画面へ戻さない");
});

test("もうあるブランチ: 決まった場所のワークツリーがあればすぐそこで始め、なければ取り出す。ほかの場所で使っていれば、チャットを作らずに断る", async () => {
  const t = prepare();
  t.git("branch", "feat/old");
  t.git("branch", "feat/away");
  const placed = await t.send({ new_worktree_branch: "feat/old" });
  const folder = await untilPlaced(t, placed.body.id);
  const again = await t.send({ new_worktree_branch: "feat/old", new_worktree_base: { kind: "checkout" } });
  assert.deepEqual([again.status, again.body.worktree_path], [201, folder]);

  t.git("worktree", "add", "-q", `${t.repo}-away`, "feat/away");
  const before = t.store.chats.list({ projectId: t.project.id }).length;
  for (const branch of ["feat/away", "main"]) {
    const refused = await t.send({ new_worktree_branch: branch });
    assert.equal(refused.status, 400);
    assert.match(errorOf(refused), /使っているので、取り出せません/);
  }
  assert.equal(t.store.chats.list({ projectId: t.project.id }).length, before);
});

test("ほかの予約が使っている名前では始めない（チャットも残さない）", async () => {
  const t = prepare();
  const first = await t.send();
  const bases = await t.api("GET /api/projects/:projectId/git/worktree-bases", { params: { projectId: t.project.id }, query: {} });
  assert.equal(bases.body.planned.length, 1, "はじめの名前が避けられるように、予約が作る名前も返す");
  const second = await t.send();
  assert.ok(second.status >= 400, String(second.status));
  assert.deepEqual(t.store.chats.list({ projectId: t.project.id }).map((c) => c.id), [first.body.id]);
  await untilPlaced(t, first.body.id);
});

test("作る前の確かめのあとに同じ名前の予約が入ったら、作ったチャットを残さずに断る", async () => {
  const t = prepare();
  const planned = await t.runner.planMove(null, t.project, { to: { kind: "new", branch: "feat/x", base: null }, carry: false });
  const first = await t.send();
  await assert.rejects(t.runner.startReserved({ projectId: t.project.id, prompt: "あとから" }, planned, null), /ほかの予約で使っています/);
  assert.deepEqual(t.store.chats.list({ projectId: t.project.id }).map((c) => c.id), [first.body.id]);
  await untilPlaced(t, first.body.id);
});
