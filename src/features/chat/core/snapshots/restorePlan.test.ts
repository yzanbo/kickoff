import assert from "node:assert/strict";
import { test } from "vitest";
import { baselineOf, changedSkipped, pointsFrom, restoreTargets, workSpansOf, type SnapshotPoint } from "./restorePlan";

const point = (kind: "start" | "end", position: number, tree: string | null, extra: Partial<SnapshotPoint> = {}): SnapshotPoint => ({ kind, prompt_id: null, position, workdir: "/w", tree, skipped: [], ...extra });

test("巻き戻す範囲: その発言で始めた作業の始め（始め直したら最初のもの）から。作業の途中に伝えた発言はその作業の始めから。控えのない発言は null", () => {
  const points = [point("start", 1, "t1", { prompt_id: "u1" }), point("end", 3, "t2"), point("start", 5, "t3", { prompt_id: "u5" }), point("start", 5, "t4", { prompt_id: "u5" }), point("end", 9, "t5")];
  assert.deepEqual(pointsFrom(points, { id: 5, message_uuid: "u5" })?.map((p) => p.tree), ["t3", "t4", "t5"]);
  // 作業の途中（記録 7）に伝えた発言: 前の最後の控えが作業の始め
  assert.deepEqual(pointsFrom(points, { id: 7, message_uuid: "told" })?.map((p) => p.tree), ["t4", "t5"]);
  // 作業の終わりのあとの発言で、自分の始めの控えがない（控えを取り始める前・写した発言）
  assert.equal(pointsFrom(points, { id: 4, message_uuid: "old" }), null);
  assert.equal(pointsFrom(points, { id: 0 }), null);
});

test("作業のあいだ: 始めの木から同じ作業場所の次の控えまで。終わりがなければ次の作業の始めか、いま（null）。始めの控えが取れなかった作業は入れない", () => {
  const points = [
    point("start", 1, "a"),
    point("end", 2, "b"),
    point("start", 3, null),
    point("end", 4, "c"),
    point("start", 5, "d"),
    point("start", 7, "e", { workdir: "/moved" }),
    point("end", 8, "f", { workdir: "/moved" }),
    point("start", 9, "g"),
  ];
  assert.deepEqual(workSpansOf(points), [
    { workdir: "/w", from: "a", to: "b" },
    { workdir: "/w", from: "d", to: "g" },
    { workdir: "/moved", from: "e", to: "f" },
    { workdir: "/w", from: "g", to: null },
  ]);
});

test("ほかから変わったかの基準: その作業場所の最後の控え。いままで見た作業のあいだがあれば null（いまと比べない）", () => {
  const points = [point("start", 1, "a"), point("end", 2, "b"), point("start", 3, "c", { workdir: "/x" })];
  const spans = workSpansOf(points);
  assert.equal(baselineOf(points, spans, "/w"), "b");
  assert.equal(baselineOf(points, spans, "/x"), null);
});

test("戻す先: 最初に変わった作業の始めの木（あとの作業でまた変わっても、最初の作業の前に戻す）", () => {
  const spans = [
    { workdir: "/w", from: "a", to: "b" },
    { workdir: "/w", from: "c", to: "d" },
  ];
  assert.deepEqual([...restoreTargets(spans, [["x.ts"], ["x.ts", "y.ts"]])], [
    ["x.ts", "a"],
    ["y.ts", "c"],
  ]);
});

test("控えなかったファイル: 範囲の中で大きさ・時刻が変わった・できた・消えたものだけ（ずっと同じ大きなファイルは出さない）", () => {
  const big = (path: string, size: number) => ({ path, size, mtime: 1 });
  const points = [
    point("start", 1, "a", { skipped: [big("same.bin", 20), big("grown.bin", 20), big("gone.bin", 20)] }),
    point("end", 2, null, { skipped: [] }),
    point("end", 3, "b", { skipped: [big("same.bin", 20), big("grown.bin", 30), big("new.bin", 20)] }),
    point("start", 4, "c", { workdir: "/x", skipped: [big("other.bin", 1)] }),
  ];
  assert.deepEqual(changedSkipped(points, "/w"), ["gone.bin", "grown.bin", "new.bin"]);
  assert.deepEqual(changedSkipped(points, "/x"), []);
});
