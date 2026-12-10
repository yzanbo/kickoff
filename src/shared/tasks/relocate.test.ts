import assert from "node:assert/strict";
import { test } from "vitest";
import { numberedFolderOf, relocatedTaskPaths } from "./relocate";

const folders = new Map([
  [63, "0063_ツールパネルでタスクを管理する"],
  [7, "0007_新しい名前"],
]);
const folderOf = (n: number) => folders.get(n) ?? null;

test("探し直し: 「タスク/」へ移す前の場所と頭の印の付いた同じ名前のファイルは、いまのフォルダと名前のファイルを先に当てる", () => {
  assert.deepEqual(relocatedTaskPaths("開発履歴/0063_【仕様済】ツールパネルでタスクを管理する/【仕様済】ツールパネルでタスクを管理する.md", folderOf), [
    "タスク/0063_ツールパネルでタスクを管理する/ツールパネルでタスクを管理する.md",
    "タスク/0063_ツールパネルでタスクを管理する/【仕様済】ツールパネルでタスクを管理する.md",
  ]);
});

test("探し直し: 名前を変える前のフォルダの中のもの・フォルダそのもの", () => {
  assert.deepEqual(relocatedTaskPaths("タスク/0007_前の名前/図/a.png", folderOf), ["タスク/0007_新しい名前/図/a.png"]);
  assert.deepEqual(relocatedTaskPaths("タスク/0007_前の名前/前の名前.md", folderOf), ["タスク/0007_新しい名前/新しい名前.md", "タスク/0007_新しい名前/前の名前.md"]);
  assert.deepEqual(relocatedTaskPaths("タスク/0007_前の名前/メモ.md", folderOf), ["タスク/0007_新しい名前/メモ.md"]);
  assert.deepEqual(relocatedTaskPaths("開発履歴/0007_前の名前", folderOf), ["タスク/0007_新しい名前"]);
});

test("探し直し: 番号付きのフォルダがない・その番号のタスクがない・いまの場所と同じなら候補なし（拡張子のある最後の部分は番号のフォルダにしない）", () => {
  assert.deepEqual(relocatedTaskPaths("メモ/a.md", folderOf), []);
  assert.deepEqual(relocatedTaskPaths("開発履歴/0099_ない/a.md", folderOf), []);
  assert.deepEqual(relocatedTaskPaths("タスク/0007_新しい名前/新しい名前.md", folderOf), []);
  assert.deepEqual(relocatedTaskPaths("議事録/0063_まとめ.md", folderOf), []);
  assert.equal(numberedFolderOf("議事録/0063_まとめ.md"), null);
  assert.equal(numberedFolderOf("開発履歴/0063_x/a.md"), 63);
});
