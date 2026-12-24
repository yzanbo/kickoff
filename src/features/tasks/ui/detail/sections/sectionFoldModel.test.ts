import assert from "node:assert/strict";
import { test } from "vitest";
import { keepsOpen, keptDefaultOf, sectionOpenOf, withSectionOpen } from "./sectionFoldModel";

const FIRST = "2026-12-01T00:00:00Z";
const SECOND = "2026-12-02T00:00:00Z";

test("作業の欄: 覚えた開閉はその状態のあいだだけ使い、状態が変わったら（同じ名前の状態に戻ったときも）初めの値に戻る", () => {
  assert.equal(sectionOpenOf(null, FIRST, "impl", true), true);
  const closed = withSectionOpen(null, FIRST, "impl", false);
  assert.equal(sectionOpenOf(closed, FIRST, "impl", true), false);
  assert.equal(sectionOpenOf(closed, FIRST, "design", true), true);
  assert.equal(sectionOpenOf(closed, SECOND, "impl", true), true);
  // 「取消」も作業の欄と同じ覚え方
  assert.deepEqual(withSectionOpen(null, FIRST, "cancelled", true).work, { cancelled: true });
  // 次の状態で別の欄を開け閉めすると、前の状態の分は捨てる
  const next = withSectionOpen(closed, SECOND, "design", true);
  assert.deepEqual(next, { at: SECOND, work: { design: true }, rest: {} });
});

test("資料の欄と記録: 状態が変わっても、自分で開け閉めしたまま（作業の欄の開閉を捨てても残る）", () => {
  const folds = withSectionOpen(withSectionOpen(null, FIRST, "chats", true), FIRST, "impl", false);
  assert.equal(sectionOpenOf(folds, SECOND, "chats", false), true);
  assert.equal(sectionOpenOf(folds, SECOND, "files", true), true);
  assert.deepEqual(withSectionOpen(folds, SECOND, "files", false), { at: SECOND, work: {}, rest: { chats: true, files: false } });
});

test("初めの値: 同じ状態のあいだは、開く側へだけ変わる（最後の 1 件を操作しても閉じない）。状態が変わったら新しい値にする", () => {
  const opened = keptDefaultOf({ at: FIRST, open: false }, FIRST, true);
  assert.deepEqual(opened, { at: FIRST, open: true });
  assert.equal(keptDefaultOf(opened, FIRST, false), opened);
  assert.deepEqual(keptDefaultOf(opened, SECOND, false), { at: SECOND, open: false });
});

test("初めの値が変わって閉じるときは、書きかけがあれば開いたままにする", () => {
  assert.equal(keepsOpen(false, true), true);
  assert.equal(keepsOpen(false, false), false);
  assert.equal(keepsOpen(true, true), false);
});
