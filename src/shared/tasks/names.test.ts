import assert from "node:assert/strict";
import { test } from "vitest";
import { formatTaskNumber } from "@shared/chat/chatTask";
import { candidateItemName, candidateRelOf, DESIGN_FILE, designFileOf, designFilesOf, isCandidateFile, isTaskKindPath, isTaskReviewPath, nameInDir, parseTaskFolder, reviewFilePath, reviewFilesOf, reviewRoundOf, safeTaskName, specFileOf, specFilePath, stripTaskMark, taskFolderItself, taskFolderName, taskFolderOfNotePath, type TaskFileTime } from "./names";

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
  assert.equal(candidateRelOf("_tasks/_candidates/a.md"), "a.md");
  assert.equal(candidateRelOf("_tasks/_candidates"), "");
  assert.equal(candidateRelOf("_tasks/0063_a/b.md"), null);
  assert.equal(taskFolderOfNotePath("_tasks/0063_a/b.md"), "0063_a");
  assert.equal(taskFolderOfNotePath("_tasks/0063_a/写し/c.md"), "0063_a");
  assert.equal(taskFolderOfNotePath("_tasks/0063_a"), null);
  assert.equal(taskFolderOfNotePath("_tasks/_candidates/a.md"), null);
  assert.equal(taskFolderOfNotePath("開発履歴/0063_a/b.md"), null);
  assert.equal(taskFolderItself("_tasks/0063_a"), "0063_a");
  assert.equal(taskFolderItself("_tasks/_candidates"), null);
  assert.equal(taskFolderItself("_tasks/0063_a/b.md"), null);
});

test("レビューのファイル: 側ごとのフォルダの中だけを、回の番号の大きい順に並べ、番号のないものは後ろに名前の順で並べる", () => {
  assert.equal(reviewFilePath("spec", 1), "_spec-reviews/spec-review-1.md");
  assert.equal(reviewFilePath("impl", 10), "_impl-reviews/impl-review-10.md");
  assert.equal(reviewRoundOf("spec-review-10.md", "spec"), 10);
  assert.equal(reviewRoundOf("spec-review-2.html", "spec"), 2);
  for (const name of ["spec-review-0.md", "spec-review-01.md", "spec-review-.md", "spec-review.md", "1.md", "impl-review-1.md", "古い/spec-review-1.md"])
    assert.equal(reviewRoundOf(name, "spec"), null, name);
  const paths = ["一覧.md", "spec-review-9.md", reviewFilePath("spec", 2), "_spec-reviews/b.png", reviewFilePath("spec", 10), "_spec-reviews/a/図.png", reviewFilePath("impl", 3)];
  assert.deepEqual(reviewFilesOf(paths, "spec"), [reviewFilePath("spec", 10), reviewFilePath("spec", 2), "_spec-reviews/a/図.png", "_spec-reviews/b.png"]);
  assert.deepEqual(reviewFilesOf(paths, "impl"), [reviewFilePath("impl", 3)]);
  assert.deepEqual(reviewFilesOf([], "impl"), []);
  assert.equal(nameInDir("_design/図/a.png"), "図/a.png");
});

test("レビューのフォルダの中か: ノートのフォルダからでも、それを含む作業場所からでも見分ける（設計のフォルダ・タスクでないフォルダ・フォルダそのものは違う）", () => {
  for (const path of ["_tasks/0063_a/_spec-reviews/spec-review-1.md", "notes/_tasks/0063_a/_impl-reviews/図/a.png"]) assert.equal(isTaskReviewPath(path), true, path);
  for (const path of ["_tasks/0063_a/_design/design.md", "_tasks/0063_a/_spec-reviews", "_tasks/資料/_spec-reviews/a.md", "_spec-reviews/a.md", "_tasks/0063_a/古い/_spec-reviews/a.md"])
    assert.equal(isTaskReviewPath(path), false, path);
});

test("種類を決めるフォルダの中か: 仕様書・設計・レビューのフォルダの中だけ（ほかの資料とタスク候補は、外へ動かしても種類が変わらない）", () => {
  for (const path of ["_tasks/0063_a/_spec/a.md", "_tasks/0063_a/_design/図/a.png", "_tasks/0063_a/_impl-reviews/impl-review-1.md"]) assert.equal(isTaskKindPath(path), true, path);
  for (const path of ["_tasks/0063_a/メモ.md", "_tasks/0063_a/資料/_spec/a.md", "_tasks/_candidates/_spec/a.md", "_tasks/0063_a/_spec", "_spec/a.md"]) assert.equal(isTaskKindPath(path), false, path);
});

test("設計のファイル: 「_design」フォルダの中だけを、設計書を先頭に名前の順で並べる", () => {
  assert.deepEqual(designFilesOf(["design.md", "_design/図.png", DESIGN_FILE, "_design/a/メモ.md", "一覧.md"]), [DESIGN_FILE, "_design/a/メモ.md", "_design/図.png"]);
  assert.deepEqual(designFilesOf(["design.md", "設計/設計.md"]), []);
});

/** 日にちだけを変えたファイル */
const file = (path: string, day = 1): TaskFileTime => ({ path, modified_at: `2026-12-0${day}T00:00:00.000Z` });

test("仕様書: 「_spec」のすぐ下の文書だけから、「タスクの名前.md」 → 新しい順 → 名前の順に 1 つ選ぶ。文書がなければ null", () => {
  assert.equal(specFilePath("一覧"), "_spec/一覧.md");
  assert.equal(specFileOf([file("_spec/新しい.html", 9), file("_spec/一覧.md"), file("一覧.md", 9)], "一覧")?.path, "_spec/一覧.md");
  assert.equal(specFileOf([file("_spec/b.md", 1), file("_spec/a.html", 2)], "一覧")?.path, "_spec/a.html");
  assert.equal(specFileOf([file("_spec/b.html"), file("_spec/a.md")], "一覧")?.path, "_spec/a.md");
  // 貼った画像・隠しファイル・深い所・フォルダの外のものは、仕様書とみなさない
  assert.equal(specFileOf([file("_spec/画面.png"), file("_spec/.隠し.md"), file("_spec/古い/一覧.md"), file("一覧.md")], "一覧"), null);
  // ファイルかタスクの名前のどちらかだけが濁点を分けた形（NFD）でも見つけ、ディスクの名前のまま返す
  const nfd = "_spec/ガイド.md".normalize("NFD");
  assert.equal(specFileOf([file("_spec/a.md", 9), file(nfd)], "ガイド")?.path, nfd);
  assert.equal(specFileOf([file("_spec/a.md", 9), file("_spec/ガイド.md")], "ガイド".normalize("NFD"))?.path, "_spec/ガイド.md");
});

test("設計書: 「_design」のすぐ下の文書だけから、design.md → 新しい順に 1 つ選ぶ。図だけなら null", () => {
  assert.equal(designFileOf([file("_design/調べたこと.md", 9), file(DESIGN_FILE)])?.path, DESIGN_FILE);
  assert.equal(designFileOf([file("_design/a.md", 1), file("_design/画面.html", 2)])?.path, "_design/画面.html");
  assert.equal(designFileOf([file("_design/図.png"), file("_design/メモ/design.md"), file("design.md")]), null);
});
