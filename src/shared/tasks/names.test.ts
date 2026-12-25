import assert from "node:assert/strict";
import { test } from "vitest";
import { formatTaskNumber } from "@shared/chat/chatTask";
import { candidateItemName, candidateRelOf, DESIGN_FILE, designFilesOf, isCandidateFile, isTaskReviewPath, nameInDir, parseTaskFolder, reviewFilePath, reviewFilesOf, reviewRoundOf, safeTaskName, specFileOf, stripTaskMark, taskFolderItself, taskFolderName, taskFolderOfNotePath } from "./names";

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

test("タスクの名前はファイル名に使えない文字を置き換え、空・空白と「.」だけなら null", () => {
  assert.equal(safeTaskName("a/b:c"), "a-b-c");
  assert.equal(safeTaskName("  前後の空白  "), "前後の空白");
  for (const name of ["", "   ", ".", "..", ". .", "\u3000"]) assert.equal(safeTaskName(name), null);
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

test("レビューのファイル: 側ごとのフォルダの中だけを、回の番号の大きい順に並べ、番号のないものは後ろに名前の順で並べる", () => {
  assert.equal(reviewFilePath("spec", 1), "仕様レビュー/仕様レビュー 1 回目.md");
  assert.equal(reviewFilePath("impl", 10), "実装後レビュー/実装後レビュー 10 回目.md");
  assert.equal(reviewRoundOf("仕様レビュー 10 回目.md", "spec"), 10);
  for (const name of ["仕様レビュー 0 回目.md", "仕様レビュー 01 回目.md", "仕様レビュー 1回目.md", "仕様レビュー.md", "1 回目.md", "実装後レビュー 1 回目.md", "古い/仕様レビュー 1 回目.md"])
    assert.equal(reviewRoundOf(name, "spec"), null, name);
  const paths = ["一覧.md", "仕様レビュー 9 回目.md", reviewFilePath("spec", 2), "仕様レビュー/b.png", reviewFilePath("spec", 10), "仕様レビュー/a/図.png", reviewFilePath("impl", 3)];
  assert.deepEqual(reviewFilesOf(paths, "spec"), [reviewFilePath("spec", 10), reviewFilePath("spec", 2), "仕様レビュー/a/図.png", "仕様レビュー/b.png"]);
  assert.deepEqual(reviewFilesOf(paths, "impl"), [reviewFilePath("impl", 3)]);
  assert.deepEqual(reviewFilesOf([], "impl"), []);
  // Finder などで作った、濁点を分けた名前（NFD）のフォルダも見つけ、開けるように元の名前のまま返す
  const nfd = [reviewFilePath("spec", 1), reviewFilePath("spec", 2)].map((p) => p.normalize("NFD"));
  assert.notEqual(nfd[0], reviewFilePath("spec", 1));
  assert.deepEqual(reviewFilesOf(nfd, "spec"), [nfd[1], nfd[0]]);
  assert.equal(nameInDir(nfd[0] ?? "").normalize("NFC"), "仕様レビュー 1 回目.md");
  assert.equal(nameInDir("設計/図/a.png"), "図/a.png");
  assert.equal(isTaskReviewPath(`タスク/0063_a/${nfd[0]}`), true);
});

test("レビューのフォルダの中か: ノートのフォルダからでも、それを含む作業場所からでも見分ける（設計のフォルダ・タスクでないフォルダ・フォルダそのものは違う）", () => {
  for (const path of ["タスク/0063_a/仕様レビュー/仕様レビュー 1 回目.md", "notes/タスク/0063_a/実装後レビュー/図/a.png"]) assert.equal(isTaskReviewPath(path), true, path);
  for (const path of ["タスク/0063_a/設計/設計.md", "タスク/0063_a/仕様レビュー", "タスク/資料/仕様レビュー/a.md", "仕様レビュー/a.md", "タスク/0063_a/古い/仕様レビュー/a.md"]) assert.equal(isTaskReviewPath(path), false, path);
});

test("設計のファイル: 「設計」フォルダの中だけを、設計書を先頭に名前の順で並べる", () => {
  assert.deepEqual(designFilesOf(["設計.md", "設計/図.png", DESIGN_FILE, "設計/a/メモ.md", "一覧.md"]), [DESIGN_FILE, "設計/a/メモ.md", "設計/図.png"]);
  assert.deepEqual(designFilesOf(["設計.md", "設計書.md"]), []);
});

test("仕様書: 「タスクの名前.md」 → HTML の仕様書（名前を変える前の名前でも見つける）。どちらもなければ null", () => {
  assert.equal(specFileOf(["設計.md", "一覧 仕様書.html", "一覧.md"], "一覧"), "一覧.md");
  assert.equal(specFileOf(["設計.md", "前の名前 仕様書.html"], "一覧"), "前の名前 仕様書.html");
  assert.equal(specFileOf(["b 仕様書.html", "a 仕様書.html"], "一覧"), "a 仕様書.html");
  assert.equal(specFileOf(["設計.md", "仕様書.html", "画面.html"], "一覧"), null);
  // ファイルかタスクの名前のどちらかだけが NFD でも見つけ、ディスクの名前のまま返す
  const nfd = "ガイド.md".normalize("NFD");
  assert.equal(specFileOf([nfd], "ガイド"), nfd);
  assert.equal(specFileOf(["ガイド.md"], "ガイド".normalize("NFD")), "ガイド.md");
});
