import assert from "node:assert/strict";
import { test } from "vitest";
import { nextDraft, shownText, showsUnsaved } from "./savedDraft";

test("savedDraft: 書きかけがなければ保存した値を出し、保存した値と同じに戻したら書きかけを消す（空にした書きかけは残す）", () => {
  assert.equal(shownText(null, "保存した文"), "保存した文");
  assert.equal(shownText("", "保存した文"), "");
  assert.equal(nextDraft("保存した文", "保存した文"), null);
  assert.equal(nextDraft("", "保存した文"), "");
  assert.equal(nextDraft("書きかけ", ""), "書きかけ");
});

test("savedDraft: 「保存していない書きかけ」は、欄を出したときから残っていて、いまも保存した値と違う間だけ", () => {
  assert.equal(showsUnsaved(true, "書きかけ", "保存した文"), true);
  // 欄を出してから書き始めた
  assert.equal(showsUnsaved(false, "書きかけ", "保存した文"), false);
  // 保存した・保存した値に戻した
  assert.equal(showsUnsaved(true, "保存した文", "保存した文"), false);
  assert.equal(showsUnsaved(true, null, "保存した文"), false);
});
