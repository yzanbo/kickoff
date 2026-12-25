import assert from "node:assert/strict";
import { test } from "vitest";
import type { FolderMoveUnit } from "@shared/folderMove/types";
import { absentConfirmOf, noticeTextOf } from "./noticeModel";

const unit = (over: Partial<FolderMoveUnit>): FolderMoveUnit => ({ project_ids: [1], name: "alpha", state: "pending", reason: "開けません", missing: [], conflicts: [], moved: false, ...over });
const NONE = { finished: null, waiting: [], failed: null };

test("知らせることがなければ出さない", () => {
  assert.equal(noticeTextOf(NONE), null);
});

test("済んだこと: 動かしたノートと、ぶつかって残したもの。多ければ残りは件数だけ", () => {
  const text = noticeTextOf({ ...NONE, finished: { names: ["a", "b", "c", "d", "e", "f", "g"], conflicts: ["_tasks/0001_x/設計.md"] } });
  assert.deepEqual(text?.lines.map((l) => l.text), ["新しい名前にしたノートのフォルダ: a・b・c・d・e ほか 2 件", "同じ名前があったので、元の名前のまま残したもの: _tasks/0001_x/設計.md"]);
  assert.equal(text?.retry, false);
});

test("済んでいないもの: 理由と、使えないものを書く。見つからないフォルダのある行だけ、ないまま済ませられる", () => {
  const missing = unit({ name: "beta", reason: "「タスク」のフォルダが見つかりません", missing: ["タスク"] });
  const text = noticeTextOf({ ...NONE, waiting: [unit({}), missing] });
  assert.deepEqual([text?.title, text?.retry], ["フォルダの引っ越しが済んでいません", true]);
  assert.deepEqual(text?.lines.map((l) => l.absent), [null, missing, null]);
  assert.equal(text?.lines[0].text, "alpha: 開けません");
  assert.match(text?.lines[2].text ?? "", /タスク・タスク候補・新しい会議の録音は使えません/);
  assert.match(absentConfirmOf(missing).message, /「beta」の「タスク」/);
});

test("始められなかったら理由を出す。開発版で動かさないだけなら、もう一度は試さない", () => {
  assert.equal(noticeTextOf({ ...NONE, failed: "記録を読めません" })?.lines[0].text, "記録を読めません");
  const outside = noticeTextOf({ ...NONE, waiting: [unit({ state: "outside" })] });
  assert.deepEqual([outside?.title, outside?.retry], ["引っ越していないフォルダがあります", false]);
});
