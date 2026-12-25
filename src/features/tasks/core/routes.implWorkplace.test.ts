// API のテスト: 人が実装の作業場所の記録を書き換える（PUT …/impl-workplace。実装後レビューの頼む先の［実装の作業場所をここにする］と、記録を確かめられない
// ときに新しいチャットで選んだ作業場所）。どの状態でも書き換え・知らせを出す・このプロジェクトのワークツリーでない・消えたものは断る・元に戻すボタンでは記録を変えない。
// AI が状態を移したときの記録は tools.implWorkplace.test.ts
import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "vitest";
import type { TaskState } from "@shared/chat/chatTask";
import type { BusEvent } from "@shared/foundation/contract";
import type { NewTaskChatBody, TaskDetail, TaskMoveVia } from "@shared/tasks/types";
import type { ImplWorkplaceResolution, TaskWorkplace } from "@shared/tasks/workplace";
import { gitRepo } from "@/foundation/core/testing/gitRepo";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { untilPlaced } from "@/features/chat/core/testing";
import { errorOf, setup } from "@/app/core/testing/testServer";

function setupImpl() {
  const t = setup({ features: ["tasks", "worktrees"] });
  const projectId = t.project.id;
  gitRepo({ dir: t.project.repo_path, files: { "a.txt": "a\n" } });
  const events: BusEvent[] = [];
  t.bus.subscribe((e) => events.push(e));
  const create = async (name: string) => (await t.api("POST /api/projects/:projectId/tasks", { params: { projectId }, body: { name } })).body.task.number as number;
  const detail = async (number: number) => (await t.api("GET /api/projects/:projectId/tasks/:number", { params: { projectId, number } })).body as TaskDetail;
  const move = (number: number, state: TaskState, via: TaskMoveVia = "menu") => t.api("PATCH /api/projects/:projectId/tasks/:number", { params: { projectId, number }, body: { state, via } });
  const setImpl = (number: number, body: TaskWorkplace) => t.api("PUT /api/projects/:projectId/tasks/:number/impl-workplace", { params: { projectId, number }, body });
  const newChat = (number: number, body: NewTaskChatBody) => t.api("POST /api/projects/:projectId/tasks/:number/new-chat", { params: { projectId, number }, body });
  /** ワークツリーを作り、そのフォルダを返す */
  const addWorktree = async (branch: string) =>
    (await t.api("POST /api/projects/:projectId/git/worktrees", { params: { projectId }, body: { branch } })).body.find((w) => w.branch === branch)!.path;
  /** その番号の知らせ tasks の数 */
  const notices = (number: number) => events.filter((e) => e.type === "tasks" && e.project_id === projectId && e.number === number).length;
  return { ...t, projectId, create, detail, move, setImpl, newChat, addWorktree, notices };
}

/** 確かめた結果の種類と場所（ブランチは比べない） */
const placeOf = (impl: ImplWorkplaceResolution): [string, string | null] => [impl.kind, impl.kind === "main" ? null : impl.worktree_path];

test("実装の作業場所を書き換える: どの状態でも記録して知らせ、本体のパスは本体にする。ほかのワークツリー・消えたもの・形の誤り・ないタスクは断り、記録を変えない", async () => {
  const { project, create, detail, move, setImpl, addWorktree, notices } = setupImpl();
  const n = await create("書き換え");
  const wt = await addWorktree("task/0001-impl");

  // 仕様作成でも書き換える（頼むボタンの記録は実装・修正の状態だけ）
  const before = notices(n);
  const main = await setImpl(n, { kind: "main", worktree_path: null });
  assert.equal(main.status, 200);
  assert.deepEqual([main.body.task.state, main.body.impl_workplace], ["spec_writing", { kind: "main", recorded: true }]);
  assert.equal(notices(n), before + 1);
  // 同じ記録なら何も変えず、知らせも出さない
  assert.equal((await setImpl(n, { kind: "main", worktree_path: null })).status, 200);
  assert.equal(notices(n), before + 1);

  // 完了確認でも書き換える
  assert.equal((await move(n, "done_checking")).status, 200);
  const done = notices(n);
  const inWt = await setImpl(n, { kind: "worktree", worktree_path: wt });
  assert.deepEqual([inWt.body.task.state, inWt.body.impl_workplace], ["done_checking", { kind: "worktree", worktree_path: wt, branch: "task/0001-impl", recorded: true }]);
  assert.equal(notices(n), done + 1);

  // 一覧（git worktree list）に出る本体のパスは本体として記録する（一時フォルダの /var は /private/var の別名）
  assert.deepEqual((await setImpl(n, { kind: "worktree", worktree_path: fs.realpathSync(project.repo_path) })).body.impl_workplace, { kind: "main", recorded: true });
  assert.equal((await setImpl(n, { kind: "worktree", worktree_path: wt })).status, 200);

  // このプロジェクトのワークツリーでない・本体なのにフォルダを書いた・ワークツリーなのにフォルダがないは 400、ないタスクは 404
  const outside = await setImpl(n, { kind: "worktree", worktree_path: tempDir() });
  assert.equal(outside.status, 400);
  assert.match(errorOf(outside), /このプロジェクトのワークツリーではありません/);
  assert.equal((await setImpl(n, { kind: "main", worktree_path: wt })).status, 400);
  assert.equal((await setImpl(n, { kind: "worktree", worktree_path: null })).status, 400);
  assert.equal((await setImpl(99, { kind: "main", worktree_path: null })).status, 404);

  // フォルダを消したワークツリーは 404（記録は前のまま）
  const gone = await addWorktree("task/0001-gone");
  fs.rmSync(gone, { recursive: true, force: true });
  const missing = await setImpl(n, { kind: "worktree", worktree_path: gone });
  assert.equal(missing.status, 404);
  assert.match(errorOf(missing), /作業場所のフォルダが見つかりません/);
  assert.deepEqual(placeOf((await detail(n)).impl_workplace), ["worktree", wt]);
});

test("元に戻すボタン（via: undo）で実装中へ戻しても、実装の作業場所の記録は前のまま", async () => {
  const { create, detail, move, setImpl, addWorktree } = setupImpl();
  const n = await create("戻す");
  const wt = await addWorktree("task/0001-undo");
  assert.equal((await setImpl(n, { kind: "worktree", worktree_path: wt })).status, 200);
  // 実装中から実装後レビューに入り、中断して実装中へ戻す
  assert.equal((await move(n, "implementing", "notice")).status, 200);
  assert.equal((await move(n, "impl_reviewing", "notice")).status, 200);
  assert.equal((await move(n, "implementing", "undo")).status, 200);
  const d = await detail(n);
  assert.deepEqual([d.task.state, ...placeOf(d.impl_workplace)], ["implementing", "worktree", wt]);
});

test("記録を確かめられないタスクも、本体に書き換えると本体の新しいチャットで実装後レビューを頼める", async () => {
  const { call, create, detail, move, setImpl, newChat } = setupImpl();
  const n = await create("消えたWT");
  await move(n, "impl_waiting");
  const ran = await newChat(n, { text: "実行して", kind: "execute", new_worktree_branch: "task/0001-gone" });
  const worktree = await untilPlaced({ call }, ran.body.chat.id);
  await move(n, "impl_review_waiting");
  fs.rmSync(worktree, { recursive: true, force: true });
  assert.deepEqual((await detail(n)).impl_workplace.kind, "unavailable");
  assert.match(errorOf(await newChat(n, { text: "レビューして", kind: "review" })), /実装したワークツリーが見つからないか利用できない状態です/);

  assert.equal((await setImpl(n, { kind: "main", worktree_path: null })).status, 200);
  const review = await newChat(n, { text: "レビューして", kind: "review" });
  assert.equal(review.status, 201);
  assert.deepEqual([review.body.chat.worktree_path, review.body.detail.task.state], [null, "impl_reviewing"]);
});
