import assert from "node:assert/strict";
import { test } from "vitest";
import type { DbErTable } from "@shared/database/types";
import { buildErNodes, type ErNodeSource } from "./erNodes";

const table = (name: string): DbErTable => ({ name, columns: [], foreign_keys: [] }) as unknown as DbErTable;

const source = (over: Partial<ErNodeSource> = {}): ErNodeSource => ({
  shown: [table("a"), table("b"), table("c")],
  detail: "all",
  keyColumns: new Map(),
  positionOf: () => null,
  hovered: null,
  near: null,
  focus: null,
  ...over,
});

test("buildErNodes: 位置は覚えた位置・前の箱・原点の順。測った大きさは前の箱から引き継ぐ", () => {
  const positionOf = (name: string) => (name === "a" ? { x: 1, y: 2 } : null);
  const first = buildErNodes([], source({ positionOf }));
  assert.deepEqual(first.map((n) => n.position), [{ x: 1, y: 2 }, { x: 0, y: 0 }, { x: 0, y: 0 }]);
  const moved = first.map((n) => ({ ...n, position: { x: 9, y: 9 }, measured: { width: 100, height: 50 } }));
  const next = buildErNodes(moved, source({ shown: [table("a"), table("b")], positionOf }));
  assert.deepEqual(next.map((n) => [n.id, n.position, n.measured?.width]), [["a", { x: 1, y: 2 }, 100], ["b", { x: 9, y: 9 }, 100]]);
});

test("buildErNodes: 乗せているテーブル・つながったテーブル・ほかを分け、まわりを見ている中心に印を付ける", () => {
  const nodes = buildErNodes([], source({ hovered: "a", near: new Set(["a", "b"]), focus: "c" }));
  assert.deepEqual(nodes.map((n) => [n.data.tone, n.data.center]), [["focus", false], ["near", false], ["dim", true]]);
  assert.deepEqual(buildErNodes([], source()).map((n) => n.data.tone), [null, null, null]);
});
