// API のテスト: ステップの回と 2 つのリスト（実行・レビュー）。足す先・並べ替え・進みの数え方・控えの往復。共通の準備は testing/testServer.ts
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import type { TaskState } from "@shared/chat/chatTask";
import type { StepKind } from "@shared/tasks/steps";
import type { TaskDetail } from "@shared/tasks/types";
import { setup } from "@/app/core/testing/testServer";

function setupRounds() {
  const t = setup({ features: ["tasks"] });
  const projectId = t.project.id;
  const root = path.join(t.noteFake.defaultDir, t.project.name, "タスク");
  const params = { projectId, number: 1 };
  const detail = async () => (await t.api("GET /api/projects/:projectId/tasks/:number", { params })).body as TaskDetail;
  const board = async () => (await t.api("GET /api/projects/:projectId/tasks", { params: { projectId } })).body;
  const step = (text: string, kind?: StepKind, after?: number | null) => t.api("POST /api/projects/:projectId/tasks/:number/steps", { params, body: { text, kind, after } });
  const check = (stepId: number) => t.api("PATCH /api/projects/:projectId/tasks/:number/steps/:stepId", { params: { ...params, stepId }, body: { checked: true } });
  const move = (state: TaskState) => t.api("PATCH /api/projects/:projectId/tasks/:number", { params, body: { state } });
  const confirm = () => t.api("POST /api/projects/:projectId/tasks/:number/confirm", { params });
  const readBackup = (folder: string) => JSON.parse(fs.readFileSync(path.join(root, folder, ".kickoff-task.json"), "utf8"));
  const lists = (d: TaskDetail) => d.steps.map((s) => `${s.round}:${s.kind}:${s.text}`);
  return { ...t, projectId, root, params, detail, board, step, check, move, confirm, readBackup, lists };
}

test("2 つのリスト: 種類を指して足し、同じリストの中で並べ替える（混ぜると断る）。レビュー中の進みはレビューのリストで数え、控えに回と種類を書く", async () => {
  const { api, projectId, params, detail, board, step, check, move, confirm, readBackup, lists } = setupRounds();
  await api("POST /api/projects/:projectId/tasks", { params: { projectId }, body: { name: "二つ" } });
  // レビューのリストだけでは実行待ちにできない（数えるのは実行のリスト）
  const [view] = ((await step("見る", "review")).body as TaskDetail).steps;
  assert.equal((await confirm()).status, 400);
  const run = ((await step("作る")).body as TaskDetail).steps.find((s) => s.text === "作る")!.id;
  const first = (await step("先に", "review", null)).body as TaskDetail;
  assert.deepEqual(lists(first), ["1:review:先に", "1:review:見る", "1:run:作る"]);
  // 足す先と違うリストのステップの後ろには足せない
  assert.equal((await step("合わない", "run", view!.id)).status, 400);
  const reviewIds = first.steps.filter((s) => s.kind === "review").map((s) => s.id);
  const order = (ids: number[]) => api("PUT /api/projects/:projectId/tasks/:number/steps/order", { params, body: { ids } });
  assert.equal((await order([...reviewIds, run])).status, 400);
  assert.deepEqual(lists((await order([...reviewIds].reverse())).body), ["1:review:見る", "1:review:先に", "1:run:作る"]);

  assert.equal((await confirm()).body.task.state, "ready");
  assert.deepEqual([(await detail()).task.steps_total, (await detail()).task.steps_checked], [1, 0]);
  await move("running");
  await check(run);
  await move("review_waiting");
  const reviewing = (await move("reviewing")).body.task;
  assert.deepEqual([reviewing.steps_checked, reviewing.steps_total], [0, 2]);
  await check(view!.id);
  assert.deepEqual(
    (await board()).tasks.map((t: { steps_checked: number; steps_total: number }) => [t.steps_checked, t.steps_total]),
    [[1, 2]],
  );
  assert.deepEqual((await move("confirming")).body.task.steps_total, 1);

  const backup = readBackup("0001_二つ");
  assert.equal(backup.round, 1);
  assert.deepEqual(
    backup.steps.map((s: { text: string; round: number; kind: string }) => [s.round, s.kind, s.text]),
    [
      [1, "review", "見る"],
      [1, "review", "先に"],
      [1, "run", "作る"],
    ],
  );
});

test("控えの往復: 回と種類を書いた控えはそのまま戻し、取り込み待ちの進みはいまの回で数える", async () => {
  const { root, detail, board, lists, api, projectId } = setupRounds();
  const backup = {
    kind: "kickoff-task",
    version: 1,
    number: 1,
    name: "直した",
    state: "reviewing",
    state_changed_at: "2026-11-02T00:00:00.000Z",
    cancel_reason: null,
    steps_confirmed_at: "2026-11-01T00:00:00.000Z",
    round: 2,
    steps: [
      { text: "前の実行", round: 1, kind: "run", checked_at: "2026-11-01T00:00:00.000Z", checked_by: "ai" },
      { text: "直す", round: 2, kind: "run", checked_at: "2026-11-02T00:00:00.000Z", checked_by: "ai" },
      { text: "観点", round: 2, kind: "review", checked_at: null, checked_by: null },
    ],
    refs: [],
    history: [],
  };
  fs.mkdirSync(path.join(root, "0001_直した"), { recursive: true });
  fs.writeFileSync(path.join(root, "0001_直した", ".kickoff-task.json"), JSON.stringify(backup));
  assert.deepEqual((await board()).pending.map((p: { backup: unknown }) => p.backup), [{ state: "reviewing", steps_total: 1, steps_checked: 0 }]);
  await api("POST /api/projects/:projectId/task-imports", { params: { projectId }, body: { folders: ["0001_直した"] } });
  const d = await detail();
  assert.deepEqual([d.task.round, d.task.steps_total], [2, 1]);
  assert.deepEqual(lists(d), ["1:run:前の実行", "2:run:直す", "2:review:観点"]);
});

test("新しい回: レビュー待ち・確認待ち・完了から検討中へ戻すたびに空から作り、取消から戻すときは作らない。前の回のステップは変えられない", async () => {
  const { api, projectId, params, detail, step, check, move, confirm, lists } = setupRounds();
  await api("POST /api/projects/:projectId/tasks", { params: { projectId }, body: { name: "回" } });
  /** いまの回に実行のステップを 1 つ書いて、実行してレビュー待ちまで進める */
  const runRound = async (text: string) => {
    const added = ((await step(text)).body as TaskDetail).steps.at(-1)!;
    await confirm();
    await move("running");
    await check(added.id);
    await move("review_waiting");
    return added;
  };
  const first = await runRound("1 回目");
  const second = (await move("considering")).body as TaskDetail;
  assert.deepEqual([second.task.round, second.task.steps_total, second.task.steps_confirmed_at], [2, 0, null]);
  // 新しい回は空なので、書くまで実行待ちにできない
  assert.equal((await confirm()).status, 400);
  // 前の回のステップは残すが、変えられない
  const stepParams = { ...params, stepId: first.id };
  assert.equal((await api("PATCH /api/projects/:projectId/tasks/:number/steps/:stepId", { params: stepParams, body: { checked: false } })).status, 409);
  assert.equal((await api("DELETE /api/projects/:projectId/tasks/:number/steps/:stepId", { params: stepParams })).status, 409);

  await runRound("2 回目");
  await move("reviewing");
  await move("confirming");
  assert.equal(((await move("considering")).body as TaskDetail).task.round, 3);
  await runRound("3 回目");
  await move("done");
  assert.equal(((await move("considering")).body as TaskDetail).task.round, 4);
  // 取消から戻すときは同じ回のまま（確定前に戻すだけ）
  await step("4 回目");
  await confirm();
  await api("PATCH /api/projects/:projectId/tasks/:number", { params, body: { state: "cancelled", cancel_reason: "やめる" } });
  const restored = ((await move("considering")).body as TaskDetail).task;
  assert.deepEqual([restored.round, restored.steps_total, restored.steps_confirmed_at], [4, 1, null]);
  assert.deepEqual(lists(await detail()), ["1:run:1 回目", "2:run:2 回目", "3:run:3 回目", "4:run:4 回目"]);
});
