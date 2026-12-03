import assert from "node:assert/strict";
import { test } from "vitest";
import { fileLinkPlaceOf, fileMenuPlaces } from "./linkPlace";

test("fileLinkPlaceOf: 右の欄を置ければ、ファイルのタブがなくても（共通のチャット）右の欄", () => {
  assert.equal(fileLinkPlaceOf({ side: true, toolPanelFiles: true }), "side");
  assert.equal(fileLinkPlaceOf({ side: true, toolPanelFiles: false }), "side");
});

test("fileLinkPlaceOf: 右の欄を置けなければ、ファイルのタブのない共通のチャットは別ウィンドウ・プロジェクトのチャットはファイルのタブ", () => {
  assert.equal(fileLinkPlaceOf({ side: false, toolPanelFiles: false }), "window");
  assert.equal(fileLinkPlaceOf({ side: false, toolPanelFiles: true }), "toolPanel");
});

test("fileMenuPlaces: ファイルのタブがなければ押したときの開き方だけ（右の欄を置けなければ別ウィンドウ）、あればツールパネルのファイルも出す", () => {
  assert.deepEqual(fileMenuPlaces({ side: true, toolPanelFiles: false }), ["side"]);
  assert.deepEqual(fileMenuPlaces({ side: false, toolPanelFiles: false }), ["window"]);
  assert.deepEqual(fileMenuPlaces({ side: true, toolPanelFiles: true }), ["side", "toolPanel"]);
  assert.deepEqual(fileMenuPlaces({ side: false, toolPanelFiles: true }), ["toolPanel"]);
});
