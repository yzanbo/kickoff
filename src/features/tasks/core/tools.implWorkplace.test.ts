// AI のツール: edit_task の state で実装・直しの状態へ入るときの実装の作業場所の記録（決まりは aiImplWorkplaceOf）。ステップ作成を通れば AI のチャットの
// 作業場所で上書きし、直接入れば記録を残し、記録がない・確かめられないなら記録する。作業の書き込み（check_step）では書き換えない。
// 共通のチャットからは記録しないのは tools.proposals.test.ts、人が書き換えるのは routes.implWorkplace.test.ts
import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "vitest";
import type { TaskState } from "@shared/chat/chatTask";
import type { TaskDetail } from "@shared/tasks/types";
import type { ImplWorkplaceResolution } from "@shared/tasks/workplace";
import { gitRepo } from "@/foundation/core/testing/gitRepo";
import { sendAndWait } from "@/features/chat/core/testing";
import { setup, watchTools } from "@/app/core/testing/testServer";

/** タスクの機能とワークツリーを組み立て、本体・ワークツリーのチャットから AI のツールを呼ぶ形を返す */
function setupTools() {
  const t = setup({ features: ["tasks", "worktrees"] });
  const projectId = t.project.id;
  gitRepo({ dir: t.project.repo_path, files: { "a.txt": "a\n" } });
  const tools = watchTools(t, t.mcpTools);
  const create = async (name: string) => (await t.api("POST /api/projects/:projectId/tasks", { params: { projectId }, body: { name } })).body.task.number as number;
  const detail = async (number: number) => (await t.api("GET /api/projects/:projectId/tasks/:number", { params: { projectId, number } })).body as TaskDetail;
  const addStep = async (number: number, text: string) =>
    ((await t.api("POST /api/projects/:projectId/tasks/:number/steps", { params: { projectId, number }, body: { text } })).body as TaskDetail).steps.at(-1)!.id;
  /** 人がメニューから移す */
  const move = async (number: number, state: TaskState) =>
    assert.equal((await t.api("PATCH /api/projects/:projectId/tasks/:number", { params: { projectId, number }, body: { state, via: "menu" } })).status, 200);
  const addWorktree = async (branch: string) =>
    (await t.api("POST /api/projects/:projectId/git/worktrees", { params: { projectId }, body: { branch } })).body.find((w) => w.branch === branch)!.path;
  /** 新しいチャット（worktree を渡せばそのワークツリー）で 1 回送り、その作業のツール */
  const chatWithTools = async (worktree?: string) => {
    await sendAndWait(t, { projectId, text: "x", ...(worktree ? { body: { worktree_path: worktree } } : {}) });
    const servers = tools.lastTools();
    return (name: string, args: Record<string, unknown> = {}) => tools.call(name, args, servers);
  };
  /** 記録の種類と場所（ブランチは比べない） */
  const placeOf = async (number: number): Promise<[string, string | null]> => {
    const impl: ImplWorkplaceResolution = (await detail(number)).impl_workplace;
    return [impl.kind, impl.kind === "main" ? null : impl.worktree_path];
  };
  return { ...t, projectId, create, detail, addStep, move, addWorktree, chatWithTools, placeOf };
}

test("ステップ作成を通って実装中・実装後レビュー修正中へ入ると AI のチャットの作業場所で上書きし、ほかから直接入ったときと作業の書き込みでは書き換えない", async () => {
  const { api, projectId, create, addStep, move, addWorktree, chatWithTools, placeOf } = setupTools();
  const wt = await addWorktree("task/0001-impl");
  const inMain = await chatWithTools();
  const inWt = await chatWithTools(wt);
  const n = await create("実装");
  const step = await addStep(n, "作る");
  await move(n, "impl_waiting");

  // 実装待ちから実装ステップ作成へ（直接。記録がないので記録する）→ 実装ステップ作成から実装中へ（ステップ作成を通ったので上書き）
  await inMain("edit_task", { kind: "state", number: n, state: "impl_step_writing" });
  assert.deepEqual(await placeOf(n), ["main", null]);
  await inWt("edit_task", { kind: "state", number: n, state: "implementing" });
  assert.deepEqual(await placeOf(n), ["worktree", wt]);

  // 本体のチャットがステップにチェックを入れても（作業の書き込み）書き換えない
  await inMain("check_step", { number: n, step_id: step });
  assert.deepEqual(await placeOf(n), ["worktree", wt]);

  // 本体のチャットに「実装中に戻して」と頼んだ（実装後レビュー待ちから直接）: 記録はワークツリーのまま
  await move(n, "impl_review_waiting");
  await inMain("edit_task", { kind: "state", number: n, state: "implementing" });
  assert.deepEqual(await placeOf(n), ["worktree", wt]);

  // 直し: 確認から直接実装後レビュー修正ステップ作成へは残し、そこから実装後レビュー修正中へ（ステップ作成を通った）は上書きする
  await move(n, "impl_review_checking");
  assert.equal((await api("POST /api/projects/:projectId/tasks/:number/findings", { params: { projectId, number: n }, body: { title: "直す" } })).status, 201);
  await inMain("edit_task", { kind: "state", number: n, state: "impl_review_fix_step_writing" });
  assert.deepEqual(await placeOf(n), ["worktree", wt]);
  await inMain("edit_task", { kind: "state", number: n, state: "impl_review_fixing" });
  assert.deepEqual(await placeOf(n), ["main", null]);
});

test("ほかの状態から直接入ったとき、記録がない・確かめられない（記録したワークツリーを消した）なら AI のチャットの作業場所を記録する", async () => {
  const { create, detail, move, addWorktree, chatWithTools, placeOf } = setupTools();
  const wt = await addWorktree("task/0001-gone");
  const inMain = await chatWithTools();
  const inWt = await chatWithTools(wt);
  const n = await create("記録なし");

  // 記録がない: 実装後レビュー待ちから直接実装中へ入ると、そのチャットのワークツリーを記録する
  await move(n, "impl_review_waiting");
  await inWt("edit_task", { kind: "state", number: n, state: "implementing" });
  assert.deepEqual(await placeOf(n), ["worktree", wt]);

  // 記録したワークツリーを消すと確かめられない。直接入った本体のチャットの作業場所を記録する
  fs.rmSync(wt, { recursive: true, force: true });
  await move(n, "impl_review_waiting");
  assert.equal((await detail(n)).impl_workplace.kind, "unavailable");
  await inMain("edit_task", { kind: "state", number: n, state: "implementing" });
  assert.deepEqual(await placeOf(n), ["main", null]);
});

test("前の実装がほかのワークツリーにあれば、実装ステップ作成と直に実装中へ移した返事で、進める前に聞くよう伝える。聞いているあいだ記録は変わらない", async () => {
  const { create, move, addStep, addWorktree, chatWithTools, placeOf } = setupTools();
  const wt = await addWorktree("task/0001-before");
  const inMain = await chatWithTools();
  const inWt = await chatWithTools(wt);
  const n = await create("やり直し");
  const toState = async (call: typeof inMain, state: TaskState) => String(JSON.stringify(await call("edit_task", { kind: "state", number: n, state })));
  const asks = `前の実装は \`${wt}\` にあります。`;

  // 記録がなければ添えない
  await move(n, "impl_waiting");
  assert.ok(!(await toState(inWt, "impl_step_writing")).includes("前の実装は"));
  await addStep(n, "作る");
  await toState(inWt, "implementing");
  assert.deepEqual(await placeOf(n), ["worktree", wt]);
  // read_task にも、記録した場所とブランチが出る
  assert.ok(JSON.stringify(await inMain("read_task", { number: n })).includes(`実装した作業場所: \`${wt}\`（ブランチ task/0001-before）`));

  // 本体のチャットが実装ステップ作成へ: 次にすることの案内の前に添える。記録は変わらない
  await move(n, "impl_waiting");
  const start = await toState(inMain, "impl_step_writing");
  assert.ok(start.includes(`${asks}ステップを書く前に、そこへ移って進めるかを利用者に聞いてください`), start);
  assert.ok(start.indexOf(asks) < start.indexOf("いまのリスト（実装 N）"));
  assert.deepEqual(await placeOf(n), ["worktree", wt]);

  // 直に実装中へ: 同じく添え、記録は変わらない。そのワークツリーのチャットには添えない
  await move(n, "impl_review_waiting");
  assert.ok((await toState(inMain, "implementing")).includes(`${asks}作業を始める前に、`));
  assert.deepEqual(await placeOf(n), ["worktree", wt]);
  await move(n, "impl_waiting");
  assert.ok(!(await toState(inWt, "impl_step_writing")).includes("前の実装は"));
});
