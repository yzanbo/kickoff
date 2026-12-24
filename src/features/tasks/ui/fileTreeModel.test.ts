import assert from "node:assert/strict";
import { test } from "vitest";
import type { NoteEntry } from "@shared/notes/types";
import { taskDesignEntries, taskDesignFiles, taskFileTree, taskReviewFile, taskReviewFiles, type TaskFileNode } from "./fileTreeModel";

const entry = (path: string, dir = false, day = 1): NoteEntry => ({ path, dir, modified_at: `2026-12-0${day}T00:00:00Z` });

/** 木を [名前, 中身] の形にする（比べやすく） */
const shape = (nodes: TaskFileNode[]): unknown[] => nodes.map((n) => (n.children ? [n.key, shape(n.children)] : n.key));

test("ファイルの木: タスクのフォルダの中だけを、仕様書のフォルダ・ほかのフォルダ・ファイルの順に並べる（空のフォルダも出す）", () => {
  const entries = [
    entry("_tasks", true),
    entry("_tasks/0063_一覧", true),
    entry("_tasks/0063_一覧/_design", true),
    entry("_tasks/0063_一覧/_spec/一覧.md"),
    entry("_tasks/0063_一覧/diagrams", true),
    entry("_tasks/0063_一覧/diagrams/画面.drawio"),
    entry("_tasks/0063_一覧/empty", true),
    entry("_tasks/0063_一覧/a.png"),
    entry("_tasks/0064_ほか/ほか.md"),
    entry("_tasks/0063_一覧のつづき/x.md"),
    entry("メモ.md"),
  ];
  assert.deepEqual(shape(taskFileTree(entries, "0063_一覧")), [["_spec", ["_spec/一覧.md"]], ["_design", []], ["diagrams", ["diagrams/画面.drawio"]], ["empty", []], "a.png"]);
});

test("ファイルの木: 「.」で始まる名前とその中は出さない", () => {
  const entries = [entry("_tasks/0001_a/.kickoff-task.json"), entry("_tasks/0001_a/.隠し", true), entry("_tasks/0001_a/.隠し/b.md"), entry("_tasks/0001_a/a.md")];
  assert.deepEqual(shape(taskFileTree(entries, "0001_a")), ["a.md"]);
});

test("レビューのファイル: その側のフォルダの中だけ（フォルダの外の同じ名前・ほかのタスク・フォルダ・隠しファイルは見ない）。いちばん新しいものは文書から選ぶ", () => {
  const entries = [
    entry("_tasks/0063_一覧/_spec-reviews", true),
    entry("_tasks/0063_一覧/_spec-reviews/spec-review-1.md"),
    entry("_tasks/0063_一覧/_spec-reviews/spec-review-2.md"),
    entry("_tasks/0063_一覧/_spec-reviews/.DS_Store"),
    entry("_tasks/0063_一覧/_impl-reviews/画面.png"),
    entry("_tasks/0063_一覧/spec-review-9.md"),
    entry("_tasks/0064_ほか/_spec-reviews/spec-review-5.md"),
  ];
  assert.deepEqual(taskReviewFiles(entries, "0063_一覧", "spec"), ["_spec-reviews/spec-review-2.md", "_spec-reviews/spec-review-1.md"]);
  assert.equal(taskReviewFile(entries, "0063_一覧", "spec"), "_spec-reviews/spec-review-2.md");
  assert.deepEqual(taskReviewFiles(entries, "0063_一覧", "impl"), ["_impl-reviews/画面.png"]);
  assert.equal(taskReviewFile(entries, "0063_一覧", "impl"), null);
  assert.deepEqual(taskReviewFiles(entries, "0065_なし", "spec"), []);
});

test("設計書は設計のフォルダ、仕様書は仕様書のフォルダから選ぶ（ほかのタスク・フォルダの外は見ない）。決まった名前のものがなければ新しいもの", () => {
  const entries = [
    entry("_tasks/0063_一覧/一覧.md"),
    entry("_tasks/0063_一覧/_spec/前の仕様.md"),
    entry("_tasks/0063_一覧/_spec/画面.html", false, 2),
    entry("_tasks/0063_一覧/design.md"),
    entry("_tasks/0063_一覧/_design/図.png"),
    entry("_tasks/0064_ほか/_design/図.png"),
    entry("_tasks/0064_ほか/_design/design.md"),
    entry("_tasks/0064_ほか/_design/ほか.md", false, 2),
  ];
  assert.deepEqual(taskDesignFiles(entries, "0063_一覧", "一覧"), { design: null, spec: "_spec/画面.html" });
  assert.deepEqual(taskDesignFiles(entries, "0064_ほか", "ほか"), { design: "_design/design.md", spec: null });
  assert.deepEqual(taskDesignEntries(entries, "0063_一覧"), [{ path: "_design/図.png", modified_at: "2026-12-01T00:00:00Z" }]);
  assert.deepEqual(taskDesignEntries(entries, "0064_ほか").map((f) => f.path), ["_design/design.md", "_design/ほか.md", "_design/図.png"]);
});
