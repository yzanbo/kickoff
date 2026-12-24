import assert from "node:assert/strict";
import { test } from "vitest";
import { jsonCodec, leavesDocument, projectPathsOf } from "./dragKind";

const codec = jsonCodec((v) => (typeof v === "object" && v !== null && typeof (v as { n?: unknown }).n === "number" ? { n: (v as { n: number }).n } : undefined));

test("jsonCodec は JSON で書いて読み戻し、JSON でない・形が合わないものは undefined", () => {
  assert.deepEqual(codec.read(codec.write({ n: 3 })), { n: 3 });
  assert.equal(codec.read("{"), undefined);
  assert.equal(codec.read('{"n":"3"}'), undefined);
  assert.equal(codec.read("null"), undefined);
});

test("projectPathsOf はプロジェクトとパスの形だけを読み、文字でないパスは外す（1 つも残らなければ undefined）", () => {
  assert.deepEqual(projectPathsOf({ projectId: 2, paths: ["src/a.ts", 3, "docs"], extra: true }), { projectId: 2, paths: ["src/a.ts", "docs"] });
  assert.equal(projectPathsOf({ projectId: 2, paths: [3] }), undefined);
  assert.equal(projectPathsOf({ projectId: "2", paths: ["a"] }), undefined);
  assert.equal(projectPathsOf({ projectId: 2, paths: "a" }), undefined);
  assert.equal(projectPathsOf(null), undefined);
});

test("leavesDocument: ウィンドウの外と、埋め込んだ枠へ出たら、この文書を離れたとみなす（枠の上からそのまま外へ出ても、この文書には届かない）。中の物どうしの行き来は離れていない", () => {
  const to = (tagName: string) => ({ tagName }) as unknown as EventTarget;
  assert.deepEqual([null, to("IFRAME"), to("DIV")].map(leavesDocument), [true, true, false]);
});
