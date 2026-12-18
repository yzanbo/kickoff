import assert from "node:assert/strict";
import { test } from "vitest";
import { formatTaskNumber } from "@shared/chat/chatTask";
import { candidateItemName, candidateRelOf, isCandidateFile, parseTaskFolder, reviewFileName, reviewFileOf, reviewFilesOf, safeTaskName, stripTaskMark, taskFolderItself, taskFolderName, taskFolderOfNotePath } from "./names";

test("番号は 4 桁にそろえ、4 桁を超えたらそのまま。フォルダの名前は番号と名前を「_」でつなぐ", () => {
  assert.equal(formatTaskNumber(63), "0063");
  assert.equal(formatTaskNumber(9999), "9999");
  assert.equal(formatTaskNumber(10000), "10000");
  assert.equal(taskFolderName(63, "ツールパネルでタスクを管理する"), "0063_ツールパネルでタスクを管理する");
});

test("番号付きのフォルダだけを読む（4 桁以上の番号と「_」と名前。0 や番号のない名前はタスクとして読まない）", () => {
  assert.deepEqual(parseTaskFolder("0063_ツールパネル"), { number: 63, name: "ツールパネル" });
  assert.deepEqual(parseTaskFolder("10000_大きい番号"), { number: 10000, name: "大きい番号" });
  assert.deepEqual(parseTaskFolder("0043_【取消】名前_下線も残す"), { number: 43, name: "【取消】名前_下線も残す" });
  assert.equal(parseTaskFolder("テンプレート"), null);
  assert.equal(parseTaskFolder("063_3 桁"), null);
  assert.equal(parseTaskFolder("0000_ゼロ"), null);
  assert.equal(parseTaskFolder("0063_"), null);
});

test("名前の頭の印は状態として読んで外す（印だけの名前・途中の印は外さない）", () => {
  assert.deepEqual(stripTaskMark("【仕様済】ツールパネル"), { name: "ツールパネル", mark: "impl_waiting" });
  assert.deepEqual(stripTaskMark("【済】直した"), { name: "直した", mark: "done" });
  assert.deepEqual(stripTaskMark("【取消】やめた"), { name: "やめた", mark: "cancelled" });
  assert.deepEqual(stripTaskMark("印なし"), { name: "印なし", mark: null });
  assert.deepEqual(stripTaskMark("【済】"), { name: "【済】", mark: null });
  assert.deepEqual(stripTaskMark("途中の【済】"), { name: "途中の【済】", mark: null });
});

test("タスクの名前はファイル名に使えない文字を置き換え、空なら null", () => {
  assert.equal(safeTaskName("a/b:c"), "a-b-c");
  assert.equal(safeTaskName("  前後の空白  "), "前後の空白");
  assert.equal(safeTaskName("   "), null);
});

test("タスク候補は .md だけ。名前は拡張子を除いたもの", () => {
  assert.equal(isCandidateFile("思いつき.md"), true);
  assert.equal(isCandidateFile("見出し/思いつき.MD"), true);
  assert.equal(isCandidateFile("図.drawio"), false);
  assert.equal(isCandidateFile(".隠し.md"), false);
  assert.equal(isCandidateFile(".md"), false);
  assert.equal(candidateItemName("見出し/思いつき.md"), "思いつき");
});

test("ノートのパスからタスク候補の中か・どのタスクのフォルダのファイルか・フォルダそのものかを読む", () => {
  assert.equal(candidateRelOf("タスク/タスク候補/a.md"), "a.md");
  assert.equal(candidateRelOf("タスク/タスク候補"), "");
  assert.equal(candidateRelOf("タスク/0063_a/b.md"), null);
  assert.equal(taskFolderOfNotePath("タスク/0063_a/b.md"), "0063_a");
  assert.equal(taskFolderOfNotePath("タスク/0063_a/写し/c.md"), "0063_a");
  assert.equal(taskFolderOfNotePath("タスク/0063_a"), null);
  assert.equal(taskFolderOfNotePath("タスク/タスク候補/a.md"), null);
  assert.equal(taskFolderOfNotePath("開発履歴/0063_a/b.md"), null);
  assert.equal(taskFolderItself("タスク/0063_a"), "0063_a");
  assert.equal(taskFolderItself("タスク/タスク候補"), null);
  assert.equal(taskFolderItself("タスク/0063_a/b.md"), null);
});

test("レビューのファイル: 側ごとに 1 回目は番号なし・2 回目から番号付き。古い「レビュー N.md」は実装後レビューとして読み、番号の大きい順に並べる", () => {
  assert.deepEqual([1, 2, 10].map((n) => reviewFileName("impl", n)), ["実装後レビュー.md", "実装後レビュー 2.md", "実装後レビュー 10.md"]);
  assert.deepEqual([1, 3].map((n) => reviewFileName("spec", n)), ["仕様レビュー.md", "仕様レビュー 3.md"]);
  assert.deepEqual(reviewFileOf("仕様レビュー 2.md"), { side: "spec", number: 2 });
  assert.deepEqual(reviewFileOf("レビュー.md"), { side: "impl", number: 1 });
  for (const name of ["レビュー 0.md", "レビュー2.md", "レビューの下書き.md", "レビュー.txt", "仕様.md"]) assert.equal(reviewFileOf(name), null);
  const names = ["仕様.md", "レビュー.md", "レビュー 2.md", "実装後レビュー 3.md", "仕様レビュー.md", "実装後レビュー 2.md"];
  // 同じ番号なら新しい名前が先（古い名前の続きの番号で AI が書くため）
  assert.deepEqual(reviewFilesOf(names, "impl"), ["実装後レビュー 3.md", "実装後レビュー 2.md", "レビュー 2.md", "レビュー.md"]);
  assert.deepEqual(reviewFilesOf(names, "spec"), ["仕様レビュー.md"]);
  assert.deepEqual(reviewFilesOf([], "impl"), []);
});
