// 新しいチャットでレビューを頼むときの、実装した作業場所の照合（信頼の有無にかかわらず、チャットを作る前に 409 で断る）
import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "vitest";
import type { NewTaskChatBody } from "@shared/tasks/types";
import { gitRepo } from "@/foundation/core/testing/gitRepo";
import { untilIdle } from "@/features/chat/core/testing";
import { errorOf, setup } from "@/app/core/testing/testServer";

function setupReview() {
  const t = setup({ features: ["tasks", "worktrees"] });
  const projectId = t.project.id;
  gitRepo({ dir: t.project.repo_path, files: { "a.txt": "a\n" } });
  const create = async (name: string) => (await t.api("POST /api/projects/:projectId/tasks", { params: { projectId }, body: { name } })).body.task.number as number;
  const confirm = async (number: number) => {
    await t.api("POST /api/projects/:projectId/tasks/:number/steps", { params: { projectId, number }, body: { text: "作る" } });
    await t.api("PATCH /api/projects/:projectId/tasks/:number", { params: { projectId, number }, body: { state: "impl_waiting", via: "menu" } });
  };
  const newChat = (number: number, body: NewTaskChatBody) => t.api("POST /api/projects/:projectId/tasks/:number/new-chat", { params: { projectId, number }, body });
  const toReviewWaiting = (number: number) => t.api("PATCH /api/projects/:projectId/tasks/:number", { params: { projectId, number }, body: { state: "impl_review_waiting", via: "menu" } });
  const stateOf = async (number: number) => (await t.api("GET /api/projects/:projectId/tasks/:number", { params: { projectId, number } })).body.task.state;
  const chatCount = async () => (await t.api("GET /api/chats", {})).body.length as number;
  /** ワークツリーで実装して実装後レビュー待ちにしたタスク */
  const implementedInWorktree = async (name: string, branch: string) => {
    const number = await create(name);
    await confirm(number);
    const ran = await newChat(number, { text: "実行して", kind: "execute", new_worktree_branch: branch });
    await untilIdle({ call: t.call }, ran.body.chat.id);
    await toReviewWaiting(number);
    return { number, worktree: ran.body.chat.worktree_path as string };
  };
  return { ...t, projectId, create, confirm, newChat, toReviewWaiting, stateOf, chatCount, implementedInWorktree };
}

test("新しいチャットのレビュー: ワークツリーで実装したタスクを本体・新しいワークツリーで頼むと 409 で、チャットを作らず状態も変えない", async () => {
  const { newChat, stateOf, chatCount, implementedInWorktree } = setupReview();
  const { number, worktree } = await implementedInWorktree("WT実装", "task/0001-wt");
  const before = await chatCount();

  const inMain = await newChat(number, { text: "本体でレビュー", kind: "review" });
  assert.equal(inMain.status, 409);
  assert.match(errorOf(inMain), /実装した作業場所と異なるため、レビューを始められません/);

  const inNewWorktree = await newChat(number, { text: "新しいワークツリーでレビュー", kind: "review", new_worktree_branch: "task/0001-review" });
  assert.equal(inNewWorktree.status, 409);
  assert.match(errorOf(inNewWorktree), /新しいワークツリーでは始められません/);

  assert.equal(await chatCount(), before);
  assert.equal(await stateOf(number), "impl_review_waiting");

  // 実装したワークツリーなら始まる
  const ok = await newChat(number, { text: "実装したワークツリーでレビュー", kind: "review", worktree_path: worktree });
  assert.equal(ok.status, 201);
  assert.equal(ok.body.detail.task.state, "impl_reviewing");
});

test("新しいチャットのレビュー: 実装したワークツリーが消えて確認できないときは、理由を添えて 409", async () => {
  const { newChat, stateOf, chatCount, implementedInWorktree } = setupReview();
  const { number, worktree } = await implementedInWorktree("消えたWT", "task/0001-gone");
  fs.rmSync(worktree, { recursive: true, force: true });
  const before = await chatCount();

  const res = await newChat(number, { text: "レビューして", kind: "review" });
  assert.equal(res.status, 409);
  assert.match(errorOf(res), /実装したワークツリーが見つからないか利用できない状態です/);
  assert.equal(await chatCount(), before);
  assert.equal(await stateOf(number), "impl_review_waiting");
});

test("新しいチャットのレビュー: 本体で実装したタスクは、本体のパスを明示しても本体として通る", async () => {
  const { api, project, projectId, create, confirm, newChat, toReviewWaiting } = setupReview();
  const number = await create("本体実装");
  await confirm(number);
  await api("PATCH /api/projects/:projectId/tasks/:number", { params: { projectId, number }, body: { state: "implementing", via: "start", impl_workplace: { kind: "main", worktree_path: null } } });
  await toReviewWaiting(number);

  // 一覧（git worktree list）に出る本体のパスで指す（一時フォルダの /var は /private/var の別名）
  const res = await newChat(number, { text: "本体でレビュー", kind: "review", worktree_path: fs.realpathSync(project.repo_path) });
  assert.equal(res.status, 201);
  assert.equal(res.body.chat.worktree_path, null);
  assert.equal(res.body.detail.task.state, "impl_reviewing");
});
