import assert from "node:assert/strict";
import { test } from "vitest";
import { candidateMoveOf, moveTargetIn, remapFoundPaths, type CandidateMove } from "./candidateMoveModel";

const inside = (rel: string) => `_tasks/_candidates/${rel}`;
const movedEvent = (from: string, to: string, more: { to_project_id?: number; to_area?: "notes" | "ai_hidden" } = {}) => candidateMoveOf({ project_id: 1, path: to, moved: { from, to, to_project_id: 1, ...more } });

test("candidateMoveOf: タスク候補の中で動いたら前後のパス、外・AI に見せないノートへ出た・ゴミ箱に入ったら行き先は null", () => {
  assert.deepEqual(movedEvent(inside("画面"), inside("見た目")), { projectId: 1, from: "画面", to: "見た目", toProjectId: 1 });
  assert.equal(movedEvent(inside("a.md"), "メモ/a.md")?.to, null);
  assert.equal(movedEvent(inside("a.md"), inside("a.md"), { to_area: "ai_hidden" })?.to, null);
  assert.deepEqual(candidateMoveOf({ project_id: 1, path: null, trashed: inside("画面") }), { projectId: 1, from: "画面", to: null, toProjectId: 1 });
  const other = movedEvent(inside("a.md"), inside("a.md"), { to_project_id: 2 });
  assert.deepEqual([other && moveTargetIn(other, 1), other && moveTargetIn(other, 2)], [null, "a.md"]);
});

test("candidateMoveOf: 関係のない知らせは null（ただの書き込み・候補の外・外から入ってきた・候補のフォルダそのもの・AI に見せないノートの中）", () => {
  assert.equal(candidateMoveOf({ project_id: 1, path: inside("a.md") }), null);
  assert.equal(movedEvent("メモ/a.md", "メモ/b.md"), null);
  assert.equal(movedEvent("メモ/a.md", inside("a.md")), null);
  assert.equal(movedEvent("_tasks/_candidates", "_tasks/前の候補"), null);
  assert.equal(candidateMoveOf({ project_id: 1, path: null, trashed: inside("a.md"), area: "ai_hidden" }), null);
});

test("remapFoundPaths: 動いた順に付け替え、同じ動きを 2 回当てても変わらない。ほかのプロジェクトの動き・なくなったものでは変えない", () => {
  const move = (from: string, to: string | null, projectId = 1): CandidateMove => ({ projectId, from, to, toProjectId: projectId });
  const paths = ["画面/a.md", "画面案/b.md", "c.md"];
  const moves = [move("画面", "見た目"), move("画面", "見た目"), move("見た目/a.md", "見た目/d.md"), move("c.md", null), move("c.md", "e.md", 2)];
  assert.deepEqual(remapFoundPaths(paths, 1, moves), ["見た目/d.md", "画面案/b.md", "c.md"]);
});
