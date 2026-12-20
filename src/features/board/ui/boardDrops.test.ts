import assert from "node:assert/strict";
import { test } from "vitest";
import { dropFixture, overHandling, resolveDrop, type Dragged, type DropTargetRef, type TargetVerdict } from "@/features/chatList/ui/testing";
import { BOARD_DROP_RULES, type BoardDropTypes } from "./boardDrops";

const { lookup, variants, task, local } = dropFixture;
/** グループの列（ほかのプロジェクトのチャットも受ける）とグループのレーン（受けない）。どちらも子チャットと下書きは受けない */
const column: BoardDropTypes["group"]["context"] = { projectId: 1, groupId: 7, handles: { archived: true, foreign: true, child: false }, draft: false };
const lane: BoardDropTypes["group"]["context"] = { ...column, handles: { ...column.handles, foreign: false } };
const taskLane: BoardDropTypes["taskLane"]["context"] = { projectId: 1, task };

const short = (v: TargetVerdict) => (v.kind === "ok" && v.passOn ? "ok>" : v.kind);
const ref = (id: string, kind: keyof BoardDropTypes, context: unknown): DropTargetRef => ({ id, kind, context, half: "after" });
const verdictOf = (target: DropTargetRef, dragged: Dragged) => {
  const d = resolveDrop([target], dragged, BOARD_DROP_RULES, lookup);
  return d.kind === "none" ? ({ kind: "pass" } as const) : d.verdict;
};

// 列: same・mixed・other・otherWindowOver・otherWindowDrop・busy・child・archived・draft・otherWindowDraft・empty（dropFixture.variants の順）
const TABLE: [DropTargetRef, string][] = [
  [ref("column", "group", column), "ok> blocked ok ok> ok> ok> pass ok> pass pass ok>"],
  [ref("lane", "group", lane), "ok> blocked pass ok> ok> ok> pass ok> pass pass ok>"],
  [ref("task", "taskLane", taskLane), "ok blocked pass pass pass ok blocked blocked pass pass ignore"],
  [ref("untasked", "taskLane", { projectId: 1, task: null }), "ok blocked pass pass pass ok ok pass pass pass ignore"],
];

test("ボードの落とし先 × 運ぶもの: いまの落とし先と同じ判断（列だけがほかのプロジェクトのチャットを受け、子チャット・下書きは外へ渡す）", () => {
  for (const [target, row] of TABLE) {
    assert.equal(Object.values(variants).map((dragged) => short(verdictOf(target, dragged))).join(" "), row, target.id);
  }
});

test("タスクのレーンの中のグループの列: 列が受けて、外のレーンにも印を付ける（落としたときに動くのは列だけ）", () => {
  const path = [ref("column", "group", column), ref("task", "taskLane", taskLane)];
  const d = resolveDrop(path, variants.same, BOARD_DROP_RULES, lookup);
  assert.deepEqual(d.kind === "taken" && [d.target.id, d.marks, d.keeps], ["column", [{ id: "column", mark: "ok" }, { id: "task", mark: "ok" }], true]);
});

test("タスクのレーンの中のグループの列: レーンが落とせなければ、レーンを赤くして理由を出す（列は落とせるまま）", () => {
  const path = [ref("column", "group", column), ref("task", "taskLane", taskLane)];
  const d = resolveDrop(path, variants.archived, BOARD_DROP_RULES, lookup);
  assert.deepEqual(d.kind === "taken" && [d.target.id, d.marks, d.hint], [
    "column",
    [{ id: "column", mark: "ok" }, { id: "task", mark: "blocked" }],
    { text: "アーカイブ済みのチャットはタスクにつなげません", tone: "error" },
  ]);
  assert.deepEqual(overHandling(d), { accept: true, stop: true });
});

test("タスクのレーンの中のグループの列: ほかのウィンドウからは列だけが受けて外へも渡す・ほかのプロジェクトのチャットは列だけが受けてレーンへ渡さない", () => {
  const path = [ref("column", "group", column), ref("task", "taskLane", taskLane)];
  const over = resolveDrop(path, variants.otherWindowOver, BOARD_DROP_RULES, lookup);
  assert.deepEqual(over.kind === "taken" && [over.marks, over.keeps], [[{ id: "column", mark: "ok" }], false]);
  const foreign = resolveDrop(path, variants.other, BOARD_DROP_RULES, lookup);
  assert.deepEqual(foreign.kind === "taken" && [foreign.target.id, foreign.marks, foreign.keeps], ["column", [{ id: "column", mark: "ok" }], true]);
});

test("タスクのレーン: もうそのタスクにつないだチャットは、つなぐものがなくても落とせる（何もしない）", () => {
  const v = verdictOf(ref("task", "taskLane", taskLane), local(9));
  assert.deepEqual(v, { kind: "ok", plan: { link: [], relink: 0, unlink: [] }, note: null, passOn: false });
});
