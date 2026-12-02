import assert from "node:assert/strict";
import { test } from "vitest";
import { canOpenViewWindow, viewWindowScope } from "./viewWindow";

test("画面だけの新しいウィンドウ: ブラウザ（keepAlive）は開かず、ほかの画面は開ける", () => {
  assert.equal(canOpenViewWindow({ keepAlive: true }), false);
  assert.equal(canOpenViewWindow({}), true);
});

test("欄の範囲はプロジェクトと画面ごとで、メインの右サイドバー（view-side-）とも、ほかの画面のウィンドウとも重ならない", () => {
  const files = viewWindowScope(6, "files");
  assert.equal(files, "view-win-6-files");
  assert.equal(files.startsWith("view-side-"), false);
  assert.notEqual(viewWindowScope(6, "notes"), files);
  assert.notEqual(viewWindowScope(7, "files"), files);
});
