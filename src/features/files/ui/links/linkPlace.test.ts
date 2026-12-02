import assert from "node:assert/strict";
import { test } from "vitest";
import { fileLinkPlaceOf, fileMenuPlaces } from "./linkPlace";

test("fileLinkPlaceOf: 右の欄を置ければ、ファイルのタブがなくても（共通のチャット）右の欄", () => {
  assert.equal(fileLinkPlaceOf({ side: true, sidebarFiles: true }), "side");
  assert.equal(fileLinkPlaceOf({ side: true, sidebarFiles: false }), "side");
});

test("fileLinkPlaceOf: 右の欄を置けなければ、ファイルのタブのない共通のチャットは別ウィンドウ・プロジェクトのチャットはファイルのタブ", () => {
  assert.equal(fileLinkPlaceOf({ side: false, sidebarFiles: false }), "window");
  assert.equal(fileLinkPlaceOf({ side: false, sidebarFiles: true }), "sidebar");
});

test("fileMenuPlaces: ファイルのタブがなければ押したときの開き方だけ（右の欄を置けなければ別ウィンドウ）、あれば右サイドバーのファイルも出す", () => {
  assert.deepEqual(fileMenuPlaces({ side: true, sidebarFiles: false }), ["side"]);
  assert.deepEqual(fileMenuPlaces({ side: false, sidebarFiles: false }), ["window"]);
  assert.deepEqual(fileMenuPlaces({ side: true, sidebarFiles: true }), ["side", "sidebar"]);
  assert.deepEqual(fileMenuPlaces({ side: false, sidebarFiles: true }), ["sidebar"]);
});
