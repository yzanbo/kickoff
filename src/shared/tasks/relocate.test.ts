import assert from "node:assert/strict";
import { test } from "vitest";
import { movedInTask, numberedFolderOf, relocatedTaskPaths } from "./relocate";

const folders = new Map([
  [63, "0063_ツールパネルでタスクを管理する"],
  [7, "0007_新しい名前"],
]);
const folderOf = (n: number) => folders.get(n) ?? null;

test("前の名前の読み替え: フォルダのすぐ下にあったもの・日本語のフォルダの中のものを、いまの名前（ぶつかって元の名前で入った場所はその次）へ", () => {
  const cases: [string, string[]][] = [
    ["一覧.md", ["_spec/一覧.md"]],
    ["一覧 仕様書.html", ["_spec/一覧 仕様書.html"]],
    ["前の名前 仕様書.html", ["_spec/前の名前 仕様書.html"]],
    ["設計.md", ["_design/design.md", "_design/設計.md"]],
    ["実装設計.md", ["_design/design.md", "_design/実装設計.md"]],
    ["設計書.md", ["_design/design.md", "_design/設計書.md"]],
    ["設計と実装計画.md", ["_design/design.md", "_design/設計と実装計画.md"]],
    ["仕様レビュー.md", ["_spec-reviews/spec-review-1.md", "_spec-reviews/仕様レビュー.md"]],
    ["仕様レビュー 2.md", ["_spec-reviews/spec-review-2.md", "_spec-reviews/仕様レビュー 2.md"]],
    ["実装後レビュー 3.md", ["_impl-reviews/impl-review-3.md", "_impl-reviews/実装後レビュー 3.md"]],
    ["レビュー.md", ["_impl-reviews/impl-review-1.md", "_impl-reviews/レビュー.md"]],
    ["レビュー 12.md", ["_impl-reviews/impl-review-12.md", "_impl-reviews/レビュー 12.md"]],
    ["設計", ["_design"]],
    ["設計/設計.md", ["_design/design.md", "_design/設計.md"]],
    ["設計/設計書.md", ["_design/設計書.md"]],
    ["設計/図/a.png", ["_design/図/a.png"]],
    ["仕様レビュー", ["_spec-reviews"]],
    ["仕様レビュー/仕様レビュー 2 回目.md", ["_spec-reviews/spec-review-2.md", "_spec-reviews/仕様レビュー 2 回目.md"]],
    ["実装後レビュー/実装後レビュー 10 回目.md", ["_impl-reviews/impl-review-10.md", "_impl-reviews/実装後レビュー 10 回目.md"]],
    ["実装後レビュー/画面.png", ["_impl-reviews/画面.png"]],
    // 前の名前でないもの（利用者の資料と、いまの名前）は動かさない
    ["メモ.md", []],
    ["コードレビュー.md", []],
    ["レビュー 0.md", []],
    ["一覧.drawio", []],
    ["図/設計.md", []],
    ["資料/仕様レビュー/a.md", []],
    ["_design/design.md", []],
    ["_spec/一覧.md", []],
  ];
  for (const [rest, want] of cases) assert.deepEqual(movedInTask(rest, "一覧", "一覧"), want, rest);
});

test("前の名前の読み替え: 仕様書は、頭の印と変えたあとのタスクの名前でも当てる。「設計」という名前のタスクの「設計.md」は仕様書。濁点を分けた名前（NFD）も同じに読む", () => {
  assert.deepEqual(movedInTask("【済】前.md", "【済】前", "後"), ["_spec/後.md", "_spec/【済】前.md"]);
  assert.deepEqual(movedInTask("設計.md", "設計", "設計"), ["_spec/設計.md"]);
  assert.deepEqual(movedInTask("ガイド.md".normalize("NFD"), "ガイド", "ガイド"), ["_spec/ガイド.md"]);
  assert.equal(movedInTask("仕様レビュー/仕様レビュー 1 回目.md".normalize("NFD"), "一覧", "一覧")[0], "_spec-reviews/spec-review-1.md");
});

test("探し直し: 前の名前の置き場の中のものは、いまのフォルダといまの名前のものを先に当てる", () => {
  const now = "_tasks/0063_ツールパネルでタスクを管理する";
  assert.deepEqual(relocatedTaskPaths("開発履歴/0063_【仕様済】ツールパネルでタスクを管理する/【仕様済】ツールパネルでタスクを管理する.md", folderOf), [
    `${now}/_spec/ツールパネルでタスクを管理する.md`,
    `${now}/_spec/【仕様済】ツールパネルでタスクを管理する.md`,
    `${now}/【仕様済】ツールパネルでタスクを管理する.md`,
  ]);
  assert.deepEqual(relocatedTaskPaths("タスク/0007_前の名前/設計/設計.md", folderOf), [
    "_tasks/0007_新しい名前/_design/design.md",
    "_tasks/0007_新しい名前/_design/設計.md",
    "_tasks/0007_新しい名前/設計/設計.md",
  ]);
  assert.deepEqual(relocatedTaskPaths("タスク/0007_前の名前/図/a.png", folderOf), ["_tasks/0007_新しい名前/図/a.png"]);
  assert.deepEqual(relocatedTaskPaths("開発履歴/0007_前の名前", folderOf), ["_tasks/0007_新しい名前"]);
  // 名前からは種類の分からない文書は、最後に仕様書・設計のフォルダの中も見る
  assert.deepEqual(relocatedTaskPaths("タスク/0007_前の名前/仕様.md", folderOf), ["_tasks/0007_新しい名前/仕様.md", "_tasks/0007_新しい名前/_spec/仕様.md", "_tasks/0007_新しい名前/_design/仕様.md"]);
});

test("探し直し: いまの置き場の中のものは、名前を変えたあとのフォルダを先に当て、前の名前の読み替えは後ろにする", () => {
  assert.deepEqual(relocatedTaskPaths("_tasks/0007_前の名前/_spec/前の名前.md", folderOf), ["_tasks/0007_新しい名前/_spec/新しい名前.md", "_tasks/0007_新しい名前/_spec/前の名前.md"]);
  assert.deepEqual(relocatedTaskPaths("_tasks/0007_前の名前/図/a.png", folderOf), ["_tasks/0007_新しい名前/図/a.png"]);
  assert.deepEqual(relocatedTaskPaths("_tasks/0007_前の名前/設計.md", folderOf), [
    "_tasks/0007_新しい名前/設計.md",
    "_tasks/0007_新しい名前/_design/design.md",
    "_tasks/0007_新しい名前/_design/設計.md",
  ]);
});

test("探し直し: 番号付きのフォルダのない前の名前の置き場（タスク候補・置き場そのもの・取り込んでいないフォルダ）も読み替える", () => {
  assert.deepEqual(relocatedTaskPaths("タスク/タスク候補/見出し/案.md", folderOf), ["_tasks/_candidates/見出し/案.md"]);
  // タスク候補の中の、番号のように見えるフォルダはタスクではない
  assert.deepEqual(relocatedTaskPaths("タスク/タスク候補/0007_案/a.md", folderOf), ["_tasks/_candidates/0007_案/a.md"]);
  assert.deepEqual(relocatedTaskPaths("タスク", folderOf), ["_tasks"]);
  assert.deepEqual(relocatedTaskPaths("タスク/テンプレート/a.md", folderOf), ["_tasks/テンプレート/a.md"]);
  assert.deepEqual(relocatedTaskPaths("タスク/0099_取り込み待ち/a.md", folderOf), ["_tasks/0099_取り込み待ち/a.md"]);
});

test("探し直し: 思い当たる場所がない・いまの場所と同じなら候補なし（拡張子のある最後の部分は番号のフォルダにしない）", () => {
  assert.deepEqual(relocatedTaskPaths("メモ/a.md", folderOf), []);
  assert.deepEqual(relocatedTaskPaths("開発履歴/0099_ない/a.md", folderOf), []);
  assert.deepEqual(relocatedTaskPaths("_tasks/0007_新しい名前/メモ.md", folderOf), []);
  assert.deepEqual(relocatedTaskPaths("_tasks/_candidates/ない.md", folderOf), []);
  // 番号のように見えるだけの、別の用のフォルダ
  assert.deepEqual(relocatedTaskPaths("_tasks/_candidates/0007_案/設計.md", folderOf), []);
  assert.deepEqual(relocatedTaskPaths("_recordings/0007_会議/設計.md", folderOf), []);
  // 利用者のフォルダの中なら、種類のフォルダへは広げない
  assert.deepEqual(relocatedTaskPaths("資料/0007_前の名前/設計.md", folderOf), ["_tasks/0007_新しい名前/設計.md"]);
  assert.deepEqual(relocatedTaskPaths("資料/0007_前の名前/仕様.md", folderOf), ["_tasks/0007_新しい名前/仕様.md"]);
  assert.deepEqual(relocatedTaskPaths("議事録/0063_まとめ.md", folderOf), []);
  assert.equal(numberedFolderOf("議事録/0063_まとめ.md"), null);
  assert.equal(numberedFolderOf("開発履歴/0063_x/a.md"), 63);
});
