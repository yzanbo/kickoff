import assert from "node:assert/strict";
import { test } from "vitest";
import type { NoteEntry } from "@shared/notes/types";
import { sideCountsOf } from "@shared/tasks/findingHome";
import { makeTaskDetail, makeTaskReview, makeTaskStep, makeTaskStepList, makeTaskSummary } from "@shared/tasks/testing";
import type { TaskDetail, TaskSummary } from "@shared/tasks/types";
import { workFlowOf } from "./workFlowModel";

const AT = "2026-12-01T00:00:00Z";
const detailOf = (task: Partial<TaskSummary>, rest: Partial<TaskDetail> = {}) => makeTaskDetail(1, { task: makeTaskSummary(1, task), ...rest });
const flowOf = (detail: TaskDetail, files: readonly string[] | null) =>
  workFlowOf(
    detail,
    sideCountsOf(detail.task.state, detail.findings, detail.fix_target_ids),
    files && files.map((path) => ({ path: `タスク/${detail.task.folder}/${path}`, dir: false, modified_at: AT }) as NoteEntry),
  );

test("ノートの一覧から、設計とレビューのファイルを欄ごとに分け、見出しの印と文も同じ値から出す", () => {
  const detail = detailOf({ state: "implementing" }, { reviews: [makeTaskReview(1, { side: "spec" })], step_lists: [makeTaskStepList(1)], steps: [makeTaskStep(1, "a", { list_id: 1 })] });
  const flow = flowOf(detail, ["設計/図.svg", "設計/設計.md", "仕様レビュー/仕様レビュー 1 回目.md"]);
  assert.deepEqual(flow.design.files, [
    { path: "設計/設計.md", modified_at: AT },
    { path: "設計/図.svg", modified_at: AT },
  ]);
  assert.deepEqual([flow.design.written, flow.design.head.note?.text], [true, "設計.md"]);
  assert.deepEqual([flow.review.spec.files, flow.review.impl.files], [["仕様レビュー/仕様レビュー 1 回目.md"], []]);
  assert.deepEqual([flow.steps.impl.head.note?.text, flow.steps.impl.defaultOpen, flow.design.defaultOpen], ["0/1", true, false]);
});

test("ノートの一覧がまだ届かない間は、ファイルを「ない」とせず null にする", () => {
  const flow = flowOf(detailOf({ state: "implementing" }), null);
  assert.deepEqual([flow.design.files, flow.design.head.note, flow.review.spec.files, flow.review.spec.head.note], [null, null, null, null]);
});
