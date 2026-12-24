import assert from "node:assert/strict";
import { test } from "vitest";
import { nextMissing, type MissingMemo } from "./missingFolderModel";

const shown: MissingMemo = { lost: ["_box/1", "_box/2"], dismissed: false };
const closed: MissingMemo = { ...shown, dismissed: true };
const both = ["_box/1", "_box/2"];

test("nextMissing: フォルダがなく、中にあるはずのものがあるときだけ覚える", () => {
  assert.deepEqual(nextMissing(null, { exists: false, expected: both, back: false }), shown);
  assert.equal(nextMissing(null, { exists: false, expected: [], back: false }), null);
  assert.equal(nextMissing(null, { exists: true, expected: both, back: false }), null);
});

test("nextMissing: 知らせている間は、新しいフォルダができても残し、見つからなかったものが 1 つでも戻れば消す", () => {
  assert.equal(nextMissing(shown, { exists: false, expected: both, back: false }), shown);
  assert.equal(nextMissing(shown, { exists: true, expected: [...both, "_box/3"], back: false }), shown);
  assert.equal(nextMissing(shown, { exists: true, expected: both, back: true }), null);
});

test("nextMissing: 見つからなかったものの記録がなくなったら消し、ほかにあるはずのものが残っていて、フォルダがなければ覚え直す", () => {
  assert.equal(nextMissing(shown, { exists: true, expected: ["_box/3"], back: false }), null);
  assert.equal(nextMissing(shown, { exists: false, expected: [], back: false }), null);
  assert.deepEqual(nextMissing(shown, { exists: false, expected: ["_box/3"], back: false }), { lost: ["_box/3"], dismissed: false });
});

test("nextMissing: × で閉じたら、フォルダができる（次に消えたらまた知らせる）か、あるはずのものがなくなるまで覚えておく", () => {
  assert.equal(nextMissing(closed, { exists: false, expected: both, back: false }), closed);
  assert.equal(nextMissing(closed, { exists: false, expected: ["_box/3"], back: false }), closed);
  assert.equal(nextMissing(closed, { exists: true, expected: both, back: false }), null);
  assert.equal(nextMissing(closed, { exists: false, expected: [], back: false }), null);
});
