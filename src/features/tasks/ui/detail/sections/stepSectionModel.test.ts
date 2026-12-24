import assert from "node:assert/strict";
import { test } from "vitest";
import { makeTaskDetail, makeTaskStep, makeTaskStepList } from "@shared/tasks/testing";
import { stepSectionViewOf } from "./stepSectionModel";

const checked = { checked_at: "2026-12-01T00:00:00Z", checked_by: "ai" as const };

test("種類ごとにリストを作った順に並べ、その種類で最後に使ったリストだけを開く。色で示すのは、いまのリストだけ。見出しは名前と進み、修正は指摘の数も", () => {
  const detail = makeTaskDetail(1, {
    step_lists: [
      makeTaskStepList(1, { number: 1, used_at: "2026-12-01T01:00:00Z" }),
      makeTaskStepList(2, { number: 2, used_at: "2026-12-01T02:00:00Z" }),
      makeTaskStepList(3, { kind: "fix", number: 1, finding_count: 3, used_at: "2026-12-01T03:00:00Z" }),
    ],
    steps: [
      makeTaskStep(1, "やり直しで残った", { list_id: 1 }),
      makeTaskStep(2, "b", { list_id: 2, is_goal: true, ...checked }),
      makeTaskStep(3, "直す", { list_id: 3, ...checked }),
      makeTaskStep(4, "確かめる", { list_id: 3, is_goal: true }),
    ],
  });
  const impl = stepSectionViewOf(detail, "impl");
  assert.deepEqual(
    impl.lists.map((l) => [l.key, l.head, l.current, l.defaultOpen, l.target, l.steps.map((s) => s.id)]),
    [
      ["list-1", "実装 1　0/1", false, false, "list:1", [1]],
      ["list-2", "実装 2　1/1", false, true, "list:2", [2]],
    ],
  );
  // 進みと残りは、最後に使ったリストだけ（前のリストの残りは数えない）
  assert.deepEqual([impl.note?.text, impl.facts, impl.latest], ["1/1", { filled: true, finished: true, left: 0, fixing: false }, "list:2"]);

  const fix = stepSectionViewOf(detail, "fix");
  assert.deepEqual(
    fix.lists.map((l) => [l.head, l.current, l.defaultOpen]),
    [["修正 1（指摘 3 件）　1/2", true, true]],
  );
  assert.deepEqual([fix.note?.text, fix.facts], ["1/2", { filled: true, finished: true, left: 1, fixing: false }]);
});

test("実装のリストがまだなければ、足すと「実装 1」ができる空のリストを開いて出す（修正のリストだけがあっても出し、いまのリストとは示さない）。修正は何も出さない", () => {
  const none = stepSectionViewOf(makeTaskDetail(1), "impl");
  assert.deepEqual(
    none.lists.map((l) => [l.key, l.head, l.current, l.defaultOpen, l.target, l.steps.length]),
    [["new", "実装 1", true, true, "current", 0]],
  );
  assert.deepEqual([none.facts, none.latest], [{ filled: false, finished: false, left: 0, fixing: false }, null]);
  const onlyFix = makeTaskDetail(1, { step_lists: [makeTaskStepList(3, { kind: "fix" })] });
  assert.deepEqual(
    stepSectionViewOf(onlyFix, "impl").lists.map((l) => [l.key, l.current]),
    [["new", false]],
  );
  assert.deepEqual(stepSectionViewOf(makeTaskDetail(1), "fix"), { lists: [], latest: null, facts: { filled: false, finished: false, left: 0, fixing: false }, note: null });
});

test("リストはあってもステップがなければ、中身がない（見出しは「まだありません」になる）", () => {
  const detail = makeTaskDetail(1, { step_lists: [makeTaskStepList(1)] });
  assert.deepEqual(stepSectionViewOf(detail, "impl").facts, { filled: false, finished: false, left: 0, fixing: false });
});
