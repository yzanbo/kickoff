import assert from "node:assert/strict";
import { test } from "vitest";
import { ChangeSet, Text } from "@codemirror/state";
import { inPlaceChanges } from "./inPlaceChanges";

const textOf = (s: string) => Text.of(s.split("\n"));
/** 書き換えを当てた文と、前の文の行（1 行だけにある目印）の頭が動いた先の行 */
function apply(before: string, after: string) {
  const changes = ChangeSet.of(inPlaceChanges(before, after), before.length);
  const doc = changes.apply(textOf(before));
  return { text: doc.toString(), lineAfter: (mark: string) => doc.lineAt(changes.mapPos(before.indexOf(mark), -1)).text };
}

test("inPlaceChanges: 同じ文なら何も書き換えない", () => {
  assert.deepEqual(inPlaceChanges("a\nb", "a\nb"), []);
  assert.deepEqual(inPlaceChanges("", ""), []);
});

test("inPlaceChanges: 末尾への追記・上への追記・上と下の両方の変更で、読んでいた行が動かない", () => {
  const before = "一\n二\n三\n四\n五";
  for (const after of ["一\n二\n三\n四\n五\n六\n", "零\n一\n二\n三\n四\n五", "一\n二\n足した\n三\n四\n五", "壱\n二\n三\n四\n五\n六", "二\n三\n四"]) {
    const done = apply(before, after);
    assert.equal(done.text, after);
    assert.equal(done.lineAfter("三"), "三");
  }
});

test("inPlaceChanges: 全体が書き換わったら、同じ行数の所に残る（短くなったら残った行の終わり）", () => {
  const before = "a1\na2\na3\na4";
  assert.equal(apply(before, "b1\nc2\nd3\ne4\nf5").lineAfter("a3"), "d3");
  assert.equal(apply(before, "x\ny").lineAfter("a4"), "y");
});

test("inPlaceChanges: 変わった行の中は、違う所だけを書き換える", () => {
  assert.deepEqual(inPlaceChanges("前\n今日は晴れ\n後", "前\n今日は雨\n後"), [{ from: 5, to: 7, insert: "雨" }]);
});

test("inPlaceChanges: 空の文・最後の改行・先頭の行の足し消しも、当てると後の文になる", () => {
  const texts = ["", "\n", "a", "a\n", "\na", "a\n\nb", "b\na\n", "a\nb\na\nb", "b\nb", "\n\n\n", "a\nx\nb\n", "😀\na", "😁\na"];
  for (const before of texts) for (const after of texts) assert.equal(apply(before, after).text, after, JSON.stringify([before, after]));
});
