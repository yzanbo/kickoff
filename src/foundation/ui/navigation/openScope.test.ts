import assert from "node:assert/strict";
import { test, vi } from "vitest";
import { useTestContributions } from "@/foundation/ui/testing/contributions";
import { open, openTargets, type OpenTarget, type OpenTargetHandler } from "./open";
import { openWithin, scopeLabelFor, type OpenScope } from "./openScope";

declare module "./open" {
  interface OpenTargetMap {
    /** テストだけの行き先 */
    scopeSample: { n: number };
  }
}

/** いつもの受け手と、偶数だけを受ける範囲 */
function setup() {
  vi.stubGlobal("location", { hash: "#/projects/1" });
  const usual: number[] = [];
  const scoped: number[] = [];
  const numberOf = (target: OpenTarget) => (target.kind === "scopeSample" ? target.n : -1);
  const handler: OpenTargetHandler<"scopeSample"> = { kind: "scopeSample", open: ({ n }) => (usual.push(n), true) };
  useTestContributions([openTargets.item(handler)]);
  const scope: OpenScope = { label: "範囲", accepts: (target) => numberOf(target) % 2 === 0, open: (target) => void scoped.push(numberOf(target)) };
  return { usual, scoped, scope };
}

test("openWithin: 受ける行き先は範囲で開き、受けない行き先はいつもの受け手で開く", () => {
  const { usual, scoped, scope } = setup();
  const openHere = openWithin(scope);
  assert.equal(openHere({ kind: "scopeSample", n: 2 }), true);
  assert.equal(openHere({ kind: "scopeSample", n: 3 }), true);
  assert.deepEqual([scoped, usual], [[2], [3]]);
});

test("openWithin: 置き場所を名指しした頼みは、受ける行き先でもいつもの受け手で開く", () => {
  const { usual, scoped, scope } = setup();
  openWithin(scope)({ kind: "scopeSample", n: 2 }, { surface: "window" });
  assert.deepEqual([scoped, usual], [[], [2]]);
});

test("openWithin: 範囲の外ではいつもの open そのもの", () => {
  assert.equal(openWithin(null), open);
});

test("scopeLabelFor: 受ける行き先のときだけ名前を返す", () => {
  const { scope } = setup();
  assert.equal(scopeLabelFor(scope, { kind: "scopeSample", n: 2 }), "範囲");
  assert.equal(scopeLabelFor(scope, { kind: "scopeSample", n: 1 }), null);
  assert.equal(scopeLabelFor(null, { kind: "scopeSample", n: 2 }), null);
});
