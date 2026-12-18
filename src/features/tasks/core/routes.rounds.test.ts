// API のテスト: ステップの回と 2 つのリスト（実行・レビュー）。足す先・並べ替え・進みの数え方・控えの往復。共通の準備は testing/testServer.ts
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import type { TaskState } from "@shared/chat/chatTask";
import type { StepKind } from "@shared/tasks/steps";
import type { TaskDetail, TaskMoveVia } from "@shared/tasks/types";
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
  // AI の番（青）へは頼むボタン（start）で入る。ほかはメニューで移す
  const move = (state: TaskState, via: TaskMoveVia = "menu") => t.api("PATCH /api/projects/:projectId/tasks/:number", { params, body: { state, via } });
  const confirm = () => t.api("POST /api/projects/:projectId/tasks/:number/confirm", { params });
  const readBackup = (folder: string) => JSON.parse(fs.readFileSync(path.join(root, folder, ".kickoff-task.json"), "utf8"));
  const lists = (d: TaskDetail) => d.steps.map((s) => `${s.round}:${s.kind}:${s.text}`);
  return { ...t, projectId, root, params, detail, board, step, check, move, confirm, readBackup, lists };
}

test("2 つのリスト: 種類を指して足し、同じリストの中で並べ替える（混ぜると断る）。実装後レビュー中の進みはレビューのリストで数え、控えに回と種類を書く", async () => {
  const { api, projectId, params, detail, board, step, check, move, confirm, readBackup, lists } = setupRounds();
  await api("POST /api/projects/:projectId/tasks", { params: { projectId }, body: { name: "二つ" } });
  // レビューのリストだけでは実装待ちにできない（数えるのは実行のリスト）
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

  assert.equal((await confirm()).body.task.state, "impl_waiting");
  assert.deepEqual([(await detail()).task.steps_total, (await detail()).task.steps_checked], [1, 0]);
  await move("implementing", "start");
  await check(run);
  await move("impl_review_waiting");
  const reviewing = (await move("impl_reviewing", "start")).body.task;
  assert.deepEqual([reviewing.steps_checked, reviewing.steps_total], [0, 2]);
  await check(view!.id);
  assert.deepEqual(
    (await board()).tasks.map((t: { steps_checked: number; steps_total: number }) => [t.steps_checked, t.steps_total]),
    [[1, 2]],
  );
  assert.deepEqual((await move("impl_review_checking")).body.task.steps_total, 1);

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

test("控えの往復: 回と種類を書いた控えはそのまま戻し、取り込み待ちの進みはいまの回で数える（古い状態の控えは割り当てて読む）", async () => {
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
  assert.deepEqual((await board()).pending.map((p: { backup: unknown }) => p.backup), [{ state: "impl_reviewing", steps_total: 1, steps_checked: 0 }]);
  await api("POST /api/projects/:projectId/task-imports", { params: { projectId }, body: { folders: ["0001_直した"] } });
  const d = await detail();
  assert.deepEqual([d.task.state, d.task.round, d.task.steps_total], ["impl_reviewing", 2, 1]);
  assert.deepEqual(lists(d), ["1:run:前の実行", "2:run:直す", "2:review:観点"]);
});

test("戻しても新しい回は作らない: 仕様作成へ戻しても確定は消さず、ステップはいまの回のまま変えられる", async () => {
  const { api, projectId, params, detail, step, check, move, confirm, lists } = setupRounds();
  await api("POST /api/projects/:projectId/tasks", { params: { projectId }, body: { name: "回" } });
  const first = ((await step("1 つ目")).body as TaskDetail).steps.at(-1)!;
  const confirmedAt = ((await confirm()).body as TaskDetail).task.steps_confirmed_at;
  assert.notEqual(confirmedAt, null);
  await move("implementing", "start");
  await check(first.id);
  await move("impl_review_waiting");
  const back = ((await move("spec_writing")).body as TaskDetail).task;
  assert.deepEqual([back.round, back.steps_total, back.steps_confirmed_at], [1, 1, confirmedAt]);
  // いまの回のステップなので、そのまま変えられ、足して確定し直せる
  assert.equal((await api("PATCH /api/projects/:projectId/tasks/:number/steps/:stepId", { params: { ...params, stepId: first.id }, body: { checked: false } })).status, 200);
  await step("2 つ目");
  assert.equal((await confirm()).status, 200);
  // 完了・取消から戻しても同じ回のまま
  await move("done");
  assert.equal(((await move("spec_writing")).body as TaskDetail).task.round, 1);
  await move("cancelled");
  assert.equal(((await move("spec_writing")).body as TaskDetail).task.round, 1);
  assert.deepEqual(lists(await detail()), ["1:run:1 つ目", "1:run:2 つ目"]);
});
