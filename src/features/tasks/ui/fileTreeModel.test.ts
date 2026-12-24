import assert from "node:assert/strict";
import { test } from "vitest";
import type { NoteEntry } from "@shared/notes/types";
import { taskDesignEntry, taskDesignFiles, taskFileTree, taskReviewFile, taskReviewFiles, type TaskFileNode } from "./fileTreeModel";

const entry = (path: string, dir = false): NoteEntry => ({ path, dir, modified_at: "2026-12-01T00:00:00Z" });

/** 木を [名前, 中身] の形にする（比べやすく） */
const shape = (nodes: TaskFileNode[]): unknown[] => nodes.map((n) => (n.children ? [n.key, shape(n.children)] : n.key));

test("ファイルの木: タスクのフォルダの中だけを、フォルダを先に名前の順で並べる（空のフォルダも出す）", () => {
  const entries = [
    entry("タスク", true),
    entry("タスク/0063_一覧", true),
    entry("タスク/0063_一覧/一覧.md"),
    entry("タスク/0063_一覧/diagrams", true),
    entry("タスク/0063_一覧/diagrams/画面.drawio"),
    entry("タスク/0063_一覧/empty", true),
    entry("タスク/0063_一覧/a.png"),
    entry("タスク/0064_ほか/ほか.md"),
    entry("タスク/0063_一覧のつづき/x.md"),
    entry("メモ.md"),
  ];
  assert.deepEqual(shape(taskFileTree(entries, "0063_一覧")), [["diagrams", ["diagrams/画面.drawio"]], ["empty", []], "a.png", "一覧.md"]);
});

test("ファイルの木: 「.」で始まる名前とその中は出さない", () => {
  const entries = [entry("タスク/0001_a/.kickoff-task.json"), entry("タスク/0001_a/.隠し", true), entry("タスク/0001_a/.隠し/b.md"), entry("タスク/0001_a/a.md")];
  assert.deepEqual(shape(taskFileTree(entries, "0001_a")), ["a.md"]);
});

test("レビューのファイル: タスクのフォルダの直下で、その側の番号のいちばん大きいもの（古い「レビュー N.md」は実装後レビュー。中のフォルダ・ほかのタスクは見ない）", () => {
  const entries = [
    entry("タスク/0063_一覧/レビュー.md"),
    entry("タスク/0063_一覧/レビュー 2.md"),
    entry("タスク/0063_一覧/実装後レビュー 3.md"),
    entry("タスク/0063_一覧/仕様レビュー.md"),
    entry("タスク/0063_一覧/古い/レビュー 9.md"),
    entry("タスク/0064_ほか/レビュー 5.md"),
    entry("タスク/0063_一覧/レビュー 4.md", true),
  ];
  assert.equal(taskReviewFile(entries, "0063_一覧", "impl"), "実装後レビュー 3.md");
  assert.equal(taskReviewFile(entries, "0063_一覧", "spec"), "仕様レビュー.md");
  assert.deepEqual(taskReviewFiles(entries, "0063_一覧", "spec"), ["仕様レビュー.md"]);
  assert.deepEqual(taskReviewFiles(entries, "0063_一覧", "impl"), ["実装後レビュー 3.md", "レビュー 2.md", "レビュー.md"]);
  assert.equal(taskReviewFile(entries, "0065_なし", "impl"), null);
  assert.deepEqual(taskReviewFiles(entries, "0065_なし", "impl"), []);
});

test("設計書と仕様書: タスクのフォルダの直下だけから選ぶ（中のフォルダ・ほかのタスク・フォルダは見ない）", () => {
  const entries = [
    entry("タスク/0063_一覧/一覧.md"),
    entry("タスク/0063_一覧/設計.md", true),
    entry("タスク/0063_一覧/古い/設計書.md"),
    entry("タスク/0064_ほか/設計.md"),
    entry("タスク/0064_ほか/ほか.md"),
  ];
  assert.deepEqual(taskDesignFiles(entries, "0063_一覧", "一覧"), { design: null, spec: "一覧.md" });
  assert.deepEqual(taskDesignFiles(entries, "0064_ほか", "ほか"), { design: "設計.md", spec: "ほか.md" });
  assert.equal(taskDesignEntry(entries, "0063_一覧"), null);
  assert.deepEqual(taskDesignEntry(entries, "0064_ほか"), { name: "設計.md", modified_at: "2026-12-01T00:00:00Z" });
});
