import assert from "node:assert/strict";
import { test } from "vitest";
import { foldTargets } from "./projectListModel";

test("foldTargets: 共通だけのときは、並びから外れた共通の開閉も読む（描くのは共通のページ）", () => {
  const common = { id: 1, kind: "common" as const };
  const alpha = { id: 2, kind: null };
  // 利用者のプロジェクトがあれば、出している並びのまま（共通が要対応で外れても、共通のページは描かない）
  assert.deepEqual(foldTargets([common, alpha], [common, alpha], [alpha]), [alpha]);
  // 共通だけ: 要対応だけ × プロジェクト別で共通に要対応がなく、並びが空でも共通を読む
  assert.deepEqual(foldTargets([common], [common], []), [common]);
  // 並びに共通があれば、そのまま（重ねない）
  const ordered = [common];
  assert.equal(foldTargets([common], [common], ordered), ordered);
  // 共通もなければ並びのまま
  assert.deepEqual(foldTargets([], [], []), []);
});
