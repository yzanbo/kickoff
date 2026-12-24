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
    files && files.map((path) => ({ path: `_tasks/${detail.task.folder}/${path}`, dir: false, modified_at: AT }) as NoteEntry),
  );

test("ノートの一覧から、設計とレビューのファイルを欄ごとに分け、見出しの印と文も同じ値から出す", () => {
  const detail = detailOf({ state: "implementing" }, { reviews: [makeTaskReview(1, { side: "spec" })], step_lists: [makeTaskStepList(1)], steps: [makeTaskStep(1, "a", { list_id: 1 })] });
  const flow = flowOf(detail, ["_spec/タスク1.md", "_design/図.svg", "_design/design.md", "_spec-reviews/spec-review-1.md"]);
  assert.deepEqual([flow.spec.file?.path, flow.spec.head.mark, flow.spec.head.note?.text], ["_spec/タスク1.md", "done", "タスク1.md"]);
  assert.deepEqual(flow.design.files, [
    { path: "_design/design.md", modified_at: AT },
    { path: "_design/図.svg", modified_at: AT },
  ]);
  assert.deepEqual([flow.design.written, flow.design.head.note?.text], [true, "design.md"]);
  assert.deepEqual([flow.review.spec.files, flow.review.impl.files], [["_spec-reviews/spec-review-1.md"], []]);
  assert.deepEqual([flow.steps.impl.head.note?.text, flow.steps.impl.defaultOpen, flow.design.defaultOpen], ["0/1", true, false]);
  // 済み 3（仕様・仕様レビュー・設計）。飛ばした欄はない
  assert.equal(flow.progress, "3 / 7");
});

test("ノートの一覧がまだ届かない間は、ファイルを「ない」とせず null にし、過ぎた欄の印と右上の数も出さない", () => {
  const flow = flowOf(detailOf({ state: "implementing" }), null);
  assert.deepEqual([flow.design.files, flow.design.head.note, flow.review.spec.files, flow.review.spec.head.note], [null, null, null, null]);
  assert.deepEqual([flow.spec.file, flow.spec.head.mark, flow.design.head.mark, flow.progress], [undefined, null, null, null]);
});

test("仕様書は HTML でもよい。設計のフォルダに図だけがあって設計書がなければ、ファイルは出すが「飛ばした」とする", () => {
  const flow = flowOf(detailOf({ state: "implementing" }), ["_spec/画面.html", "_design/図.svg"]);
  assert.deepEqual([flow.spec.file?.path, flow.spec.head.mark], ["_spec/画面.html", "done"]);
  assert.deepEqual([flow.design.files?.map((f) => f.path), flow.design.written, flow.design.head.mark, flow.design.head.note], [["_design/図.svg"], false, "skipped", null]);
});

test("「完了」「取消」は、いまその状態のときだけ日時と片付けの文を持つ", () => {
  const detail = detailOf({ state: "done", state_changed_at: AT });
  const flow = flowOf(detail, []);
  assert.deepEqual([flow.done.outcome, flow.cancelled.outcome], [{ at: AT, done: [], left: [] }, null]);
  // 何もせずに完了にしたら、飛ばした 6 つを全体から引く
  assert.equal(flow.progress, "1 / 1");
});
