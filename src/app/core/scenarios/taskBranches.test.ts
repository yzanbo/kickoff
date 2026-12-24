// 機能をまたぐ筋書き: タスクのブランチの記録（tasks）× チャットの作業・つながり（chat）× 作業場所の移動（workplaceMove）× ノート（notes）× 本物のワークツリー（worktrees）。
// どの道で始めても記録され、どの道で離れても残る。離れ方・つながり方を足したら、ここに足す
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import { setup, until } from "@/app/core/testing/testServer";
import { chatOf, isBusy, sendAndWait, untilIdle } from "@/features/chat/core/testing";
import { bareRemote, gitIn, gitRepo } from "@/foundation/core/testing/gitRepo";
import { tempDir } from "@/foundation/core/testing/tempDir";

type Ctx = ReturnType<typeof setup>;

interface Row {
  number: number;
  name: string;
  tip: string | null;
  remote: string | null;
  remote_branch: string | null;
}

/** Git のプロジェクトと、タスク・ワークツリーのチャット・記録の読み取り */
function setupBranches(ctx: Ctx = setup()) {
  const projectId = ctx.project.id;
  const repo = ctx.project.repo_path;
  const { git } = gitRepo({ dir: repo, files: { "a.txt": "a\n" } });
  const task = async (body: { name: string } | { from_candidate: string }) => {
    const made = await ctx.api("POST /api/projects/:projectId/tasks", { params: { projectId }, body });
    assert.equal(made.status, 201, JSON.stringify(made.body));
    return made.body.task;
  };
  const chatIn = async (branch: string, body: Record<string, unknown> = {}) => {
    const id = await sendAndWait(ctx, { projectId, text: "並行で", body: { new_worktree_branch: branch, ...body } });
    return { id, wt: (await chatOf(ctx, id)).worktree_path! };
  };
  const link = (number: number, chatId: number, relink = false) => ctx.api("POST /api/projects/:projectId/tasks/:number/chats", { params: { projectId, number }, body: { chat_id: chatId, relink } });
  const rows = (): Row[] =>
    (ctx.k.db.prepare("SELECT t.number, b.name, b.tip, b.remote, b.remote_branch FROM task_branches b JOIN tasks t ON t.id = b.task_id ORDER BY t.number, b.name").all() as unknown as Row[]).map((r) => ({ ...r }));
  /** 「番号:ブランチ」の一覧（番号と名前の順） */
  const names = () => rows().map((r) => `${r.number}:${r.name}`);
  /** 待たずに始めた記録が、その一覧になるまで待つ */
  const recorded = async (...want: string[]) => {
    await until(() => names().length >= want.length);
    assert.deepEqual(names(), want);
  };
  const say = (chatId: number, text = "続き") => ctx.api("POST /api/chats/:chatId/messages", { params: { chatId }, body: { text } });
  /** 作業の途中で run をして、作業を終わらせる */
  const duringTurn = async (chatId: number, run: () => unknown) => {
    const release = ctx.provider.hold();
    await say(chatId);
    await until(() => isBusy(ctx, chatId));
    await run();
    release();
    await untilIdle(ctx, chatId);
  };
  return { ...ctx, projectId, repo, git, task, chatIn, link, rows, names, recorded, say, duringTurn };
}

test("つなぐと記録し（親と一緒につながる子チャットの分も）、外しても・チャットを消しても・子を親から外しても残る", async () => {
  const t = setupBranches();
  const parent = await t.chatIn("feat/parent");
  const child = await sendAndWait(t, { projectId: t.projectId, text: "子", parentChatId: parent.id });
  assert.equal((await t.api("POST /api/chats/:chatId/workplace", { params: { chatId: child }, body: { worktree_path: null, new_worktree_branch: "feat/child" } })).status, 200);
  const { number } = await t.task({ name: "つなぐ" });
  assert.deepEqual(t.names(), []);
  assert.equal((await t.link(number, parent.id)).status, 201);
  await t.recorded("1:feat/child", "1:feat/parent");
  assert.equal((await t.api("POST /api/chats/:chatId/detach", { params: { chatId: child }, body: { parent_chat_id: null } })).status, 200);
  assert.equal((await t.api("DELETE /api/projects/:projectId/tasks/:number/chats/:chatId", { params: { projectId: t.projectId, number, chatId: parent.id } })).status, 200);
  assert.equal((await t.call("DELETE", `/api/chats/${parent.id}`)).status, 200);
  assert.deepEqual(t.names(), ["1:feat/child", "1:feat/parent"]);
});

test("つないですぐにつなぎ替えても、それぞれのタスクに、つないだときのブランチが付く。つなぎ替えたあとも前のタスクの記録は残る", async () => {
  const t = setupBranches();
  const chat = await t.chatIn("feat/x");
  await t.task({ name: "前" });
  await t.task({ name: "後" });
  await Promise.all([t.link(1, chat.id), t.link(2, chat.id, true)]);
  await t.recorded("1:feat/x", "2:feat/x");
});

test("作業の途中でブランチを切り替えたら両方が残り、作業中につなぎ替えたら、終わりのブランチは新しいタスクにだけ付く。ほかの機能の終わりの処理が投げても記録する", async () => {
  const t = setupBranches();
  const chat = await t.chatIn("feat/one");
  await t.task({ name: "前" });
  await t.task({ name: "後" });
  await t.link(1, chat.id);
  await t.recorded("1:feat/one");
  await t.duringTurn(chat.id, () => {
    gitIn(chat.wt)("switch", "-q", "-c", "feat/two");
    gitIn(chat.wt)("commit", "-q", "--allow-empty", "-m", "作業");
  });
  await t.recorded("1:feat/one", "1:feat/two");
  assert.equal(t.rows()[1]?.tip, gitIn(chat.wt)("rev-parse", "HEAD").trim());

  await t.duringTurn(chat.id, async () => {
    assert.equal((await t.link(2, chat.id, true)).status, 201);
    await until(() => t.names().includes("2:feat/two"));
    gitIn(chat.wt)("switch", "-q", "-c", "feat/three");
  });
  await t.recorded("1:feat/one", "1:feat/two", "2:feat/three", "2:feat/two");

  t.assembled.apis.chat.addTurnContributor({ name: "投げるもの", order: 900, contribute: () => null, afterTurn: () => Promise.reject(new Error("終わりの処理の失敗")) });
  await t.duringTurn(chat.id, () => gitIn(chat.wt)("switch", "-q", "-c", "feat/zz"));
  assert.ok(t.names().includes("2:feat/zz"));
});

test("本体の作業とブランチから外れた作業は記録しない。フォルダがなくても、本体のリポジトリから先を読んで記録する", async () => {
  const t = setupBranches();
  const main = await sendAndWait(t, { projectId: t.projectId, text: "本体で" });
  const detached = await t.chatIn("feat/detached");
  gitIn(detached.wt)("switch", "-q", "--detach");
  const lost = await t.chatIn("feat/lost");
  fs.rmSync(lost.wt, { recursive: true });
  await t.task({ name: "本体" });
  for (const id of [main, detached.id, lost.id]) assert.equal((await t.link(1, id)).status, 201);
  await t.recorded("1:feat/lost");
  assert.equal(t.rows()[0]?.tip, t.git("rev-parse", "feat/lost").trim());
});

test("候補をタスクにした・ノートをタスクのフォルダに入れた・控えから取り込んだとき、つなぐ操作を通らないノートのチャットの分も記録する", async () => {
  const t = setupBranches();
  const noteRoot = path.join(t.noteFake.defaultDir, t.project.name);
  /** ノートのチャット（ワークツリーで作業しているもの） */
  const noteChat = async (notePath: string, branch: string) => {
    fs.mkdirSync(path.dirname(path.join(noteRoot, notePath)), { recursive: true });
    fs.writeFileSync(path.join(noteRoot, notePath), "本文");
    const wt = path.join(tempDir({ real: true }), "wt");
    t.git("worktree", "add", "-q", "-b", branch, wt);
    return t.store.chats.create({ project_id: t.projectId, provider: "claude", title: notePath, status: "completed", note_path: notePath, worktree_path: wt });
  };
  const candidates = (await t.api("POST /api/projects/:projectId/candidates", { params: { projectId: t.projectId }, body: { title: "候補から" } })).body;
  await noteChat(`_tasks/_candidates/${candidates.path}`, "feat/candidate");
  await t.task({ from_candidate: candidates.path });
  await t.recorded("1:feat/candidate");

  await noteChat("メモ.md", "feat/note");
  assert.equal((await t.api("POST /api/projects/:projectId/notes/move", { params: { projectId: t.projectId }, body: { from: "メモ.md", to: "_tasks/0001_候補から/メモ.md" } })).status, 200);
  await t.recorded("1:feat/candidate", "1:feat/note");
  // タスクのフォルダの外へ出しても残る
  assert.equal((await t.api("POST /api/projects/:projectId/notes/move", { params: { projectId: t.projectId }, body: { from: "_tasks/0001_候補から/メモ.md", to: "メモ.md" } })).status, 200);
  assert.deepEqual(t.names(), ["1:feat/candidate", "1:feat/note"]);
  // タスクのフォルダどうしで動かしたら、移った先のタスクにも記録する。フォルダの名前を変えただけなら、記録は増えない
  const move = async (from: string, to: string) => assert.equal((await t.api("POST /api/projects/:projectId/notes/move", { params: { projectId: t.projectId }, body: { from, to } })).status, 200);
  await t.task({ name: "移った先" });
  await noteChat("_tasks/0001_候補から/続き.md", "feat/across");
  await move("_tasks/0001_候補から/続き.md", "_tasks/0002_移った先/続き.md");
  await t.recorded("1:feat/candidate", "1:feat/note", "2:feat/across");
  t.k.db.exec("DELETE FROM task_branches WHERE name = 'feat/across'");
  await move("_tasks/0002_移った先/続き.md", "メモ 2.md");
  await move("メモ 2.md", "_tasks/_candidates/続き.md");
  await move("_tasks/_candidates/続き.md", "_tasks/0002_移った先/続き.md");
  await t.recorded("1:feat/candidate", "1:feat/note", "2:feat/across");

  await noteChat("_tasks/0005_取り込む/取り込む.md", "feat/imported");
  assert.deepEqual((await t.api("POST /api/projects/:projectId/task-imports", { params: { projectId: t.projectId }, body: { folders: ["0005_取り込む"] } })).body.imported, [5]);
  await t.recorded("1:feat/candidate", "1:feat/note", "2:feat/across", "5:feat/imported");
});

test("作業場所を移すと、移る前（最後の作業のあとに切り替えたものも）と移った先の両方を記録し、本体・ほかのプロジェクトへ移しても残る", async () => {
  const t = setupBranches();
  const chat = await t.chatIn("feat/a");
  await t.task({ name: "移す" });
  await t.link(1, chat.id);
  await t.recorded("1:feat/a");
  gitIn(chat.wt)("switch", "-q", "-c", "feat/b");
  const move = (body: { worktree_path: null; new_worktree_branch?: string }) => t.api("POST /api/chats/:chatId/workplace", { params: { chatId: chat.id }, body });
  assert.equal((await move({ worktree_path: null, new_worktree_branch: "feat/c" })).status, 200);
  await t.recorded("1:feat/a", "1:feat/b", "1:feat/c");
  assert.equal((await move({ worktree_path: null })).status, 200);
  const { dir } = gitRepo({ dir: tempDir({ real: true }), files: { "z.txt": "z\n" } });
  const other = t.store.projects.create({ name: "other", repo_path: dir, provider: "claude" });
  assert.equal((await t.api("POST /api/chats/:chatId/move", { params: { chatId: chat.id }, body: { project_id: other.id } })).status, 200);
  assert.deepEqual(t.names(), ["1:feat/a", "1:feat/b", "1:feat/c"]);
});

test("本体を別のリポジトリに変えても、同じ名前の関係のないブランチの先を記録に混ぜない", async () => {
  const t = setupBranches();
  const chat = await t.chatIn("feat/x");
  await t.task({ name: "変える" });
  await t.link(1, chat.id);
  await t.recorded("1:feat/x");
  // つないだあとで先が進んでいても、変えたあとのリポジトリからは読まない
  gitIn(chat.wt)("commit", "-q", "--allow-empty", "-m", "続き");
  const before = t.rows();
  const elsewhere = gitRepo({ dir: tempDir({ real: true }), files: { "z.txt": "z\n" } });
  elsewhere.git("branch", "feat/x");
  assert.equal((await t.call("PUT", `/api/projects/${t.projectId}/repo-path`, { path: elsewhere.dir })).status, 200);
  await t.say(chat.id);
  await untilIdle(t, chat.id);
  assert.deepEqual(t.rows(), before);
});

test("人が選んだ実装の作業場所は、チャットがいなくても記録する", async () => {
  const t = setupBranches();
  await t.task({ name: "選ぶ" });
  const wt = path.join(tempDir({ real: true }), "wt");
  t.git("worktree", "add", "-q", "-b", "feat/picked", wt);
  const pick = (body: { kind: "worktree"; worktree_path: string } | { kind: "main"; worktree_path: null }) => t.api("PUT /api/projects/:projectId/tasks/:number/impl-workplace", { params: { projectId: t.projectId, number: 1 }, body });
  assert.equal((await pick({ kind: "main", worktree_path: null })).status, 200);
  assert.equal((await pick({ kind: "worktree", worktree_path: wt })).status, 200);
  await t.recorded("1:feat/picked");
});

test("起動したとき、記録を始める前からワークツリーにいるチャットの分を拾う（完了・取消のタスクの分は拾わない）", async () => {
  const t = setupBranches();
  const chats = [await t.chatIn("feat/open"), await t.chatIn("feat/done")];
  for (const [i, { id }] of chats.entries()) {
    await t.task({ name: `起動 ${i}` });
    await t.link(i + 1, id);
  }
  await t.recorded("1:feat/open", "2:feat/done");
  t.k.db.exec("DELETE FROM task_branches; UPDATE tasks SET state = 'done' WHERE number = 2");
  t.startFeature("tasks");
  await t.recorded("1:feat/open");
});

test("消す直前に、最後の先と追いかけ先を記録してから消す。同じ名前の記録があるほかのタスクは、続きの作業のときだけ書き替える", async () => {
  const t = setupBranches();
  t.git("remote", "add", "origin", bareRemote(t.repo));
  const chat = await t.chatIn("feat/x");
  const started = t.git("rev-parse", "feat/x").trim();
  const commit = (message: string) => {
    gitIn(chat.wt)("commit", "-q", "--allow-empty", "-m", message);
    return gitIn(chat.wt)("rev-parse", "HEAD").trim();
  };
  const first = commit("1");
  for (const name of ["使っている", "続き", "昔の作業"]) await t.task({ name });
  await t.link(1, chat.id);
  await t.recorded("1:feat/x");
  // 続き = いまの先の祖先で、まだ取り込まれていない。昔の作業 = 取り込み済みの先（作り始めた所）を記録している
  const copy = t.k.db.prepare("INSERT INTO task_branches (task_id, name, tip, recorded_at) SELECT id, 'feat/x', ?, '2026-12-01T00:00:00.000Z' FROM tasks WHERE number = ?");
  copy.run(first, 2);
  copy.run(started, 3);
  const last = commit("2");
  gitIn(chat.wt)("push", "-q", "-u", "origin", "feat/x");
  const removed = await t.api("POST /api/projects/:projectId/git/worktrees/remove", { params: { projectId: t.projectId }, body: { path: chat.wt, force: true, delete_branch: true } });
  assert.equal(removed.status, 200, JSON.stringify(removed.body));
  assert.deepEqual(t.rows(), [
    { number: 1, name: "feat/x", tip: last, remote: "origin", remote_branch: "feat/x" },
    { number: 2, name: "feat/x", tip: last, remote: "origin", remote_branch: "feat/x" },
    { number: 3, name: "feat/x", tip: started, remote: null, remote_branch: null },
  ]);
  // 控えにも書いてある
  const backup = JSON.parse(fs.readFileSync(path.join(t.noteFake.defaultDir, t.project.name, "_tasks", "0001_使っている", ".kickoff-task.json"), "utf8")) as { branches: { name: string; tip: string }[] };
  assert.deepEqual(backup.branches.map((b) => [b.name, b.tip]), [["feat/x", last]]);
});

test("記録を書けなくても、つなぐ・作業・ワークツリーを消すは失敗しない", async () => {
  const t = setupBranches();
  t.k.db.exec("CREATE TRIGGER refuse_task_branches BEFORE INSERT ON task_branches BEGIN SELECT RAISE(ABORT, '書けない'); END");
  const chat = await t.chatIn("feat/x");
  await t.task({ name: "書けない" });
  assert.equal((await t.link(1, chat.id)).status, 201);
  assert.equal((await t.say(chat.id)).status, 200);
  await untilIdle(t, chat.id);
  assert.equal((await chatOf(t, chat.id)).status, "completed");
  const removed = await t.api("POST /api/projects/:projectId/git/worktrees/remove", { params: { projectId: t.projectId }, body: { path: chat.wt, force: true, delete_branch: true } });
  assert.equal(removed.status, 200, JSON.stringify(removed.body));
  assert.equal(t.git("branch", "--list", "feat/x").trim(), "");
  assert.deepEqual(t.names(), []);
});
