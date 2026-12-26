import { test } from "vitest";
import assert from "node:assert/strict";
import { searchablePath, shownPath } from "@shared/foundation/pathNames";
import { candidateNotePath, CANDIDATE_FOLDER, DESIGN_DIR, DESIGN_FILE, REVIEW_DIRS, reviewFilePath, SPEC_DIR, TASK_ROOT, taskFolderPath } from "./names";
import { taskPathNaming } from "./pathNames";

const FOLDER = "0142_名前";
const at = (rest: string) => taskFolderPath(FOLDER, rest);

test("taskPathNaming.label: 決まった場所のフォルダと、番号付きのレビューのファイルだけを読み替える", () => {
  const cases: [string, string | null][] = [
    [TASK_ROOT, "_タスク"],
    [`${TASK_ROOT}/${CANDIDATE_FOLDER}`, "_タスク候補"],
    [at(SPEC_DIR), "_仕様書"],
    [at(DESIGN_DIR), "_設計"],
    [at(REVIEW_DIRS.spec), "_仕様レビュー"],
    [at(REVIEW_DIRS.impl), "_実装後レビュー"],
    [at(reviewFilePath("spec", 2)), "2 回目"],
    [at(reviewFilePath("impl", 10)), "10 回目"],
    // 設計書・仕様書・番号のないファイルは、ファイルの名前のまま
    [at(DESIGN_FILE), null],
    [at(`${SPEC_DIR}/名前.md`), null],
    [at(`${REVIEW_DIRS.spec}/図.png`), null],
    [taskFolderPath(FOLDER), null],
    // ほかの場所の同じ名前は、利用者のフォルダ
    [`資料/${TASK_ROOT}`, null],
    [candidateNotePath(DESIGN_DIR), null],
    [`${TASK_ROOT}/番号なし/${DESIGN_DIR}`, null],
    [at(`資料/${DESIGN_DIR}`), null],
    [DESIGN_DIR, null],
  ];
  for (const [path, label] of cases) assert.equal(taskPathNaming.label(path), label, path);
});

test("AI に見せないノートの同じ名前は、利用者のフォルダなので読み替えない", () => {
  assert.deepEqual([taskPathNaming.label(TASK_ROOT, "ai_hidden"), taskPathNaming.title(at(DESIGN_FILE), "ai_hidden")], [null, null]);
  assert.equal(taskPathNaming.label(TASK_ROOT, "notes"), "_タスク");
  assert.equal(shownPath(at(DESIGN_FILE), taskPathNaming, "ai_hidden"), at(DESIGN_FILE));
});

test("taskPathNaming.title: 設計とレビューのファイルに、番号と種類を付ける", () => {
  const cases: [string, string | null][] = [
    [at(DESIGN_FILE), "0142 設計"],
    [at(`${DESIGN_DIR}/図/流れ.png`), "0142 設計: 流れ.png"],
    [at(reviewFilePath("spec", 2)), "0142 仕様レビュー 2 回目"],
    [at(reviewFilePath("impl", 1)), "0142 実装後レビュー 1 回目"],
    [at(`${REVIEW_DIRS.impl}/メモ.md`), "0142 実装後レビュー: メモ.md"],
    [at(`${SPEC_DIR}/名前.md`), null],
    [at("資料.md"), null],
    [at(DESIGN_DIR), null],
    [candidateNotePath("候補.md"), null],
  ];
  for (const [path, title] of cases) assert.equal(taskPathNaming.title(path), title, path);
});

test("shownPath・searchablePath: 途中のフォルダも読み替え、探すときは両方の名前で当たる", () => {
  const review = at(reviewFilePath("spec", 2));
  assert.equal(shownPath(review, taskPathNaming), `_タスク/${FOLDER}/_仕様レビュー/2 回目`);
  assert.equal(searchablePath(review, taskPathNaming), `${review} _タスク/${FOLDER}/_仕様レビュー/2 回目`);
  assert.equal(searchablePath("メモ/a.md", taskPathNaming), "メモ/a.md");
});
