// 記録した作業場所（実装した作業場所・レビューの作業場所）の付け替えと知らせ: 本体のフォルダを変えたとき・ワークツリーを消したとき
import assert from "node:assert/strict";
import path from "node:path";
import { onTestFinished, test } from "vitest";
import type { NewTaskChatBody } from "@shared/tasks/types";
import type { ImplWorkplaceResolution } from "@shared/tasks/workplace";
import type { BusEvent } from "@shared/foundation/contract/events";
import { gitRepo } from "@/foundation/core/testing/gitRepo";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { untilIdle } from "@/features/chat/core/testing";
import { setup } from "@/app/core/testing/testServer";

/** 実装した作業場所の種類とパス（本体はパスなし）・確認できない理由 */
const implOf = (w: ImplWorkplaceResolution) => [w.kind, w.kind === "main" ? null : w.worktree_path, w.kind === "unavailable" ? w.reason : null];

/** app/ と other/ を持つリポジトリの app/ を本体にしたプロジェクトと、タスクの操作 */
function setupMoves() {
  const t = setup({ features: ["tasks", "worktrees"] });
  const { dir: top } = gitRepo({ dir: tempDir({ real: true }), files: { "app/a.txt": "a\n", "other/o.txt": "o\n" } });
  const project = t.store.projects.create({ name: "app", repo_path: path.join(top, "app"), provider: "claude" });
  const projectId = project.id;
  const events: BusEvent[] = [];
  onTestFinished(t.bus.subscribe((e) => void events.push(e)));
  const newChat = (number: number, body: NewTaskChatBody) => t.api("POST /api/projects/:projectId/tasks/:number/new-chat", { params: { projectId, number }, body });
  const detail = async (number: number) => (await t.api("GET /api/projects/:projectId/tasks/:number", { params: { projectId, number } })).body;
  /** ワークツリーで実装し、同じワークツリーの新しいチャットでレビューを始めたタスク */
  const reviewingInWorktree = async (name: string, branch: string) => {
    const number = (await t.api("POST /api/projects/:projectId/tasks", { params: { projectId }, body: { name } })).body.task.number as number;
    await t.api("POST /api/projects/:projectId/tasks/:number/steps", { params: { projectId, number }, body: { text: "作る" } });
    await t.api("PATCH /api/projects/:projectId/tasks/:number", { params: { projectId, number }, body: { state: "impl_waiting", via: "menu" } });
    const ran = await newChat(number, { text: "実行して", kind: "execute", new_worktree_branch: branch });
    await untilIdle({ call: t.call }, ran.body.chat.id);
    await t.api("PATCH /api/projects/:projectId/tasks/:number", { params: { projectId, number }, body: { state: "impl_review_waiting", via: "menu" } });
    const worktree = ran.body.chat.worktree_path as string;
    const review = await newChat(number, { text: "レビューして", kind: "review", worktree_path: worktree });
    assert.equal(review.status, 201);
    await untilIdle({ call: t.call }, review.body.chat.id);
    return { number, worktree };
  };
  const taskEvents = () => events.filter((e): e is Extract<BusEvent, { type: "tasks" }> => e.type === "tasks" && e.project_id === projectId);
  return { ...t, top, projectId, events, taskEvents, newChat, detail, reviewingInWorktree };
}

test("本体のフォルダを変える: 同じリポジトリなら実装した作業場所・レビューの作業場所を新しいワークツリーのパスへ付け替えて知らせ、別のリポジトリなら記録を変えない", async () => {
  const { call, top, projectId, events, taskEvents, newChat, detail, reviewingInWorktree } = setupMoves();
  const { number, worktree } = await reviewingInWorktree("付け替え", "task/0001-move");
  const before = await detail(number);
  assert.deepEqual(implOf(before.impl_workplace), ["worktree", worktree, null]);
  assert.deepEqual(before.reviews.map((r: { worktree_path: string | null }) => r.worktree_path), [worktree]);

  // 同じリポジトリの other/ へ変える → ワークツリーの中の other/ へ付け替え、そのタスクの知らせを出す
  events.length = 0;
  const moved = path.join(path.dirname(worktree), "other");
  assert.equal((await call("PUT", `/api/projects/${projectId}/repo-path`, { path: path.join(top, "other") })).status, 200);
  const after = await detail(number);
  assert.deepEqual(implOf(after.impl_workplace), ["worktree", moved, null]);
  assert.deepEqual(after.reviews.map((r: { worktree_path: string | null }) => r.worktree_path), [moved]);
  assert.ok(taskEvents().some((e) => e.number === number));
  // 付け替えた作業場所なら、新しいチャットでレビューを続けられる（前のパスは断る）
  const again = await newChat(number, { text: "続けて", kind: "review", worktree_path: moved });
  assert.equal(again.status, 201);
  // 作業中のチャットがある間は、本体のフォルダを変えられない
  await untilIdle({ call }, again.body.chat.id);

  // 別のリポジトリへ変える → 付け替え先がないので記録は変えず、確認できない作業場所として見せる
  const { dir: elsewhere } = gitRepo({ dir: tempDir({ real: true }), files: { "z.txt": "z" } });
  assert.equal((await call("PUT", `/api/projects/${projectId}/repo-path`, { path: elsewhere })).status, 200);
  const gone = await detail(number);
  assert.deepEqual(implOf(gone.impl_workplace), ["unavailable", moved, "missing_worktree"]);
  assert.deepEqual(gone.reviews.map((r: { worktree_path: string | null }) => r.worktree_path), [moved]);
});

test("ワークツリーを消す: そのプロジェクトのタスクの知らせ（番号なし）を出し、開いているタスク詳細に実装した作業場所を取り直させる", async () => {
  const { call, projectId, events, taskEvents, detail, reviewingInWorktree } = setupMoves();
  const { number, worktree } = await reviewingInWorktree("消す", "task/0002-remove");
  events.length = 0;
  const removed = await call("POST", `/api/projects/${projectId}/git/worktrees/remove`, { path: worktree, force: true });
  assert.equal(removed.status, 200);
  assert.ok(taskEvents().some((e) => e.number === null));
  const after = await detail(number);
  assert.deepEqual(implOf(after.impl_workplace), ["unavailable", worktree, "missing_worktree"]);
});
