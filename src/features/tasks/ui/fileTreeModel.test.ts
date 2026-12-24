import assert from "node:assert/strict";
import { test } from "vitest";
import type { NoteEntry } from "@shared/notes/types";
import { taskDesignEntries, taskDesignFiles, taskFileTree, taskReviewFile, taskReviewFiles, type TaskFileNode } from "./fileTreeModel";

const entry = (path: string, dir = false): NoteEntry => ({ path, dir, modified_at: "2026-12-01T00:00:00Z" });

/** 木を [名前, 中身] の形にする（比べやすく） */
const shape = (nodes: TaskFileNode[]): unknown[] => nodes.map((n) => (n.children ? [n.key, shape(n.children)] : n.key));

test("ファイルの木: タスクのフォルダの中だけを、仕様書・フォルダ・ファイルの順に並べる（空のフォルダも出す。仕様書がなければフォルダから）", () => {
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
  assert.deepEqual(shape(taskFileTree(entries, "0063_一覧", "一覧")), ["一覧.md", ["diagrams", ["diagrams/画面.drawio"]], ["empty", []], "a.png"]);
  assert.deepEqual(shape(taskFileTree(entries, "0063_一覧", "ほか")), [["diagrams", ["diagrams/画面.drawio"]], ["empty", []], "a.png", "一覧.md"]);
});

test("ファイルの木: 「.」で始まる名前とその中は出さない", () => {
  const entries = [entry("タスク/0001_a/.kickoff-task.json"), entry("タスク/0001_a/.隠し", true), entry("タスク/0001_a/.隠し/b.md"), entry("タスク/0001_a/a.md")];
  assert.deepEqual(shape(taskFileTree(entries, "0001_a", "a")), ["a.md"]);
});

test("レビューのファイル: その側のフォルダの中だけ（直下の前の名前・ほかのタスク・フォルダ・隠しファイルは見ない）。いちばん新しいものは文書から選ぶ", () => {
  const entries = [
    entry("タスク/0063_一覧/仕様レビュー", true),
    entry("タスク/0063_一覧/仕様レビュー/仕様レビュー 1 回目.md"),
    entry("タスク/0063_一覧/仕様レビュー/仕様レビュー 2 回目.md"),
    entry("タスク/0063_一覧/仕様レビュー/.DS_Store"),
    entry("タスク/0063_一覧/実装後レビュー/画面.png"),
    entry("タスク/0063_一覧/仕様レビュー 9.md"),
    entry("タスク/0064_ほか/仕様レビュー/仕様レビュー 5 回目.md"),
  ];
  assert.deepEqual(taskReviewFiles(entries, "0063_一覧", "spec"), ["仕様レビュー/仕様レビュー 2 回目.md", "仕様レビュー/仕様レビュー 1 回目.md"]);
  assert.equal(taskReviewFile(entries, "0063_一覧", "spec"), "仕様レビュー/仕様レビュー 2 回目.md");
  assert.deepEqual(taskReviewFiles(entries, "0063_一覧", "impl"), ["実装後レビュー/画面.png"]);
  assert.equal(taskReviewFile(entries, "0063_一覧", "impl"), null);
  assert.deepEqual(taskReviewFiles(entries, "0065_なし", "spec"), []);
});

test("設計書は「設計」フォルダから、仕様書はタスクのフォルダの直下から選ぶ（ほかのタスク・フォルダは見ない）", () => {
  const entries = [
    entry("タスク/0063_一覧/一覧.md"),
    entry("タスク/0063_一覧/設計.md"),
    entry("タスク/0063_一覧/設計/図.png"),
    entry("タスク/0064_ほか/設計/図.png"),
    entry("タスク/0064_ほか/設計/設計.md"),
    entry("タスク/0064_ほか/設計/ほか.md"),
  ];
  assert.deepEqual(taskDesignFiles(entries, "0063_一覧", "一覧"), { design: null, spec: "一覧.md" });
  assert.deepEqual(taskDesignFiles(entries, "0064_ほか", "ほか"), { design: "設計/設計.md", spec: null });
  assert.deepEqual(taskDesignEntries(entries, "0063_一覧"), [{ path: "設計/図.png", modified_at: "2026-12-01T00:00:00Z" }]);
  assert.deepEqual(taskDesignEntries(entries, "0064_ほか").map((f) => f.path), ["設計/設計.md", "設計/ほか.md", "設計/図.png"]);
});
