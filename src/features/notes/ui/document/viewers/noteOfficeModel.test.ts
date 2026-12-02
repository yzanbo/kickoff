import assert from "node:assert/strict";
import { test } from "vitest";
import { OFFICE_RENDER_MAX_BYTES, officeHandOffMessage, officeTooLarge } from "./noteOfficeModel";

test("officeTooLarge: 見出しの大きさが上限を超えれば読まずに超えるとし、見出しがない・読めなければ読んだ中身の大きさで決める", () => {
  assert.equal(OFFICE_RENDER_MAX_BYTES, 50 * 1024 * 1024);
  assert.equal(officeTooLarge(String(OFFICE_RENDER_MAX_BYTES)), false);
  assert.equal(officeTooLarge(String(OFFICE_RENDER_MAX_BYTES + 1)), true);
  assert.equal(officeTooLarge("1024"), false);
  for (const header of [null, "", "abc"]) {
    assert.equal(officeTooLarge(header), false, String(header));
    assert.equal(officeTooLarge(header, OFFICE_RENDER_MAX_BYTES + 1), true, String(header));
  }
  assert.equal(officeTooLarge("10", OFFICE_RENDER_MAX_BYTES + 1), true);
});

test("officeHandOffMessage: 大きすぎるときは上限の数、描けなかったときは理由を添えて、クイックルック・既定のアプリへ案内する", () => {
  assert.equal(officeHandOffMessage("docx", { status: "tooLarge" }), "Word の文書が大きすぎる（50 MB を超える）ので、ここでは表示しません。クイックルックで見るか、既定のアプリで開いてください。");
  assert.equal(
    officeHandOffMessage("pptx", { status: "failed", message: "壊れたファイル" }),
    "PowerPoint の資料をここでは表示できませんでした（壊れたファイル）。クイックルックで見るか、既定のアプリで開いてください。",
  );
  assert.equal(officeHandOffMessage("xlsx", { status: "failed", message: "zip ではない" }), "Excel のブックをここでは表示できませんでした（zip ではない）。クイックルックで見るか、既定のアプリで開いてください。");
});
