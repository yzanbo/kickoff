// API のテスト: 1 件の画面の欄から足す（指摘の側・ステップの実装のリスト）と、欄ごとの修正の進みに使う対象の指摘
import assert from "node:assert/strict";
import { test } from "vitest";
import type { TaskState } from "@shared/chat/chatTask";
import { sideCountsOf } from "@shared/tasks/findingHome";
import type { NewFindingBody } from "@shared/tasks/reviews";
import { currentStepList } from "@shared/tasks/steps";
import type { NewStepBody, TaskDetail } from "@shared/tasks/types";
import { sendAndWait } from "@/features/chat/core/testing";
import { manualClock } from "@/foundation/core/testing/manualClock";
import { errorOf, setup, watchTools } from "@/app/core/testing/testServer";

async function setupSections() {
  const clock = manualClock();
  const t = setup({ features: ["tasks"], clock });
  const projectId = t.project.id;
  const params = { projectId, number: 1 };
  const tools = watchTools(t, t.mcpTools);
  await t.api("POST /api/projects/:projectId/tasks", { params: { projectId }, body: { name: "欄" } });
  await sendAndWait(t, { projectId, text: "x" });
  const detail = async () => (await t.api("GET /api/projects/:projectId/tasks/:number", { params })).body as TaskDetail;
  return {
    clock,
    detail,
    move: (state: TaskState) => t.api("PATCH /api/projects/:projectId/tasks/:number", { params, body: { state, via: "menu" } }),
    tool: (input: Record<string, unknown>) => tools.call("edit_task", { number: 1, ...input }),
    addFinding: async (body: NewFindingBody) =>
      ((await t.api("POST /api/projects/:projectId/tasks/:number/findings", { params, body })).body as TaskDetail).findings.find((f) => f.title === body.title)!,
    addStep: (body: NewStepBody) => t.api("POST /api/projects/:projectId/tasks/:number/steps", { params, body }),
  };
}

test("指摘の側: 欄を選んで足すとその側になる。始まっている回が別の側なら回に付けず、同じ側なら回に付ける。省けばいまの状態で決まる", async () => {
  const { move, tool, addFinding } = await setupSections();
  // 仕様のあいだに実装後レビューの欄へ足す（部分も選べる）
  const early = await addFinding({ title: "先に気づいた", side: "impl", part: "spec" });
  assert.deepEqual([early.side, early.part, early.first_review_id], ["impl", "spec", null]);

  await move("impl_review_waiting");
  await tool({ kind: "state", state: "impl_reviewing" });
  await tool({ kind: "write_viewpoints", viewpoints: [{ text: "見る" }] });
  const other = await addFinding({ title: "仕様の欄へ", side: "spec" });
  assert.deepEqual([other.side, other.part, other.first_review_id], ["spec", null, null]);
  const same = await addFinding({ title: "実装の欄へ", side: "impl" });
  assert.deepEqual([same.side, same.part, same.first_review_side, same.first_review_number], ["impl", "code", "impl", 1]);
  assert.equal((await addFinding({ title: "省く" })).first_review_side, "impl");
});

test("実装のリストへ足す: 修正のリストを使っていても実装のリストに入り、いまのリストは替わらない。なければ作り、位置・リストの指定とは一緒に使えない", async () => {
  const { clock, detail, move, tool, addFinding, addStep } = await setupSections();
  clock.advance(1_000);
  await move("impl_review_checking");
  await addFinding({ title: "直す" });
  clock.advance(1_000);
  await tool({ kind: "state", state: "impl_review_fix_step_writing" });
  const current = async () => {
    const d = await detail();
    return `${currentStepList(d.step_lists)?.kind}: ${d.steps.map((s) => `${d.step_lists.find((l) => l.id === s.list_id)?.kind} ${s.text}`).join("・")}`;
  };
  assert.equal(await current(), "fix: ");
  clock.advance(1_000);
  assert.equal((await addStep({ text: "作る", list_kind: "impl" })).status, 201);
  // 2 つ目は、作ったリストに続けて入る
  await addStep({ text: "確かめる", list_kind: "impl", goal: true });
  await addStep({ text: "直す" });
  assert.equal(await current(), "fix: impl 作る・impl 確かめる・fix 直す");
  const d = await detail();
  assert.deepEqual(
    d.step_lists.map((l) => `${l.kind} ${l.number}`),
    ["fix 1", "impl 1"],
  );
  const refused = await addStep({ text: "混ぜる", list_kind: "impl", list_id: d.step_lists[0]!.id });
  assert.equal(refused.status, 400);
  assert.match(errorOf(refused), /リストの種類は/);
});

test("リストが 1 つもなければ、実装のリストを作っていまのリストにする", async () => {
  const { detail, addStep } = await setupSections();
  await addStep({ text: "下書き", list_kind: "impl" });
  const d = await detail();
  assert.deepEqual([currentStepList(d.step_lists)?.kind, d.steps.map((s) => s.text)], ["impl", ["下書き"]]);
});

test("修正の対象の指摘: 修正を始めるまでは空で、始めたら ☑ の指摘。欄ごとの修正の進みを足すと、タスクの進みと同じ", async () => {
  const { detail, move, tool, addFinding } = await setupSections();
  await move("impl_review_checking");
  const spec = await addFinding({ title: "仕様の残り", side: "spec" });
  const impl = await addFinding({ title: "コード", side: "impl" });
  assert.deepEqual((await detail()).fix_target_ids, []);
  await tool({ kind: "state", state: "impl_review_fixing" });
  await tool({ kind: "update_finding", finding_id: spec.id, finding_status: "fixed", note: "直した" });
  const d = await detail();
  assert.deepEqual(d.fix_target_ids.toSorted((a, b) => a - b), [spec.id, impl.id]);
  const counts = sideCountsOf(d.task.state, d.findings, d.fix_target_ids);
  assert.deepEqual([counts.spec.fixDone, counts.spec.fixTotal, counts.impl.fixDone, counts.impl.fixTotal], [1, 1, 0, 1]);
  assert.deepEqual([d.task.fix_selected_done, d.task.fix_selected_total], [1, 2]);
});
