import assert from "node:assert/strict";
import { test } from "vitest";
import { fileLinkPlaceOf, fileMenuPlaces } from "./linkPlace";

test("fileLinkPlaceOf: プロジェクトのチャットは設定に従う（ツールパネル / 別ウィンドウ）", () => {
  assert.equal(fileLinkPlaceOf({ setting: "toolPanel", toolPanelFiles: true, canWindow: true }), "toolPanel");
  assert.equal(fileLinkPlaceOf({ setting: "window", toolPanelFiles: true, canWindow: true }), "window");
});

test("fileLinkPlaceOf: 別ウィンドウを開けないときは、設定が別ウィンドウでもツールパネルに落とす", () => {
  assert.equal(fileLinkPlaceOf({ setting: "window", toolPanelFiles: true, canWindow: false }), "toolPanel");
  assert.equal(fileLinkPlaceOf({ setting: "toolPanel", toolPanelFiles: true, canWindow: false }), "toolPanel");
});

test("fileLinkPlaceOf: 共通のチャットは設定によらず別ウィンドウ（別ウィンドウを開けないときは null）", () => {
  assert.equal(fileLinkPlaceOf({ setting: "toolPanel", toolPanelFiles: false, canWindow: true }), "window");
  assert.equal(fileLinkPlaceOf({ setting: "window", toolPanelFiles: false, canWindow: true }), "window");
  assert.equal(fileLinkPlaceOf({ setting: "toolPanel", toolPanelFiles: false, canWindow: false }), null);
  assert.equal(fileLinkPlaceOf({ setting: "window", toolPanelFiles: false, canWindow: false }), null);
});

test("fileLinkPlaceOf: ファイル・変更の別ウィンドウの中のリンクは設定によらず別ウィンドウ", () => {
  assert.equal(fileLinkPlaceOf({ setting: "toolPanel", toolPanelFiles: true, canWindow: true, alwaysWindow: true }), "window");
  assert.equal(fileLinkPlaceOf({ setting: "toolPanel", toolPanelFiles: true, canWindow: false, alwaysWindow: true }), "toolPanel");
});

test("fileMenuPlaces: ツールパネルのファイルで開く・別ウィンドウで開くの 2 つ（開けない場所は省く）", () => {
  assert.deepEqual(fileMenuPlaces({ toolPanelFiles: true, canWindow: true }), ["toolPanel", "window"]);
  assert.deepEqual(fileMenuPlaces({ toolPanelFiles: true, canWindow: false }), ["toolPanel"]);
  assert.deepEqual(fileMenuPlaces({ toolPanelFiles: false, canWindow: true }), ["window"]);
  assert.deepEqual(fileMenuPlaces({ toolPanelFiles: false, canWindow: false }), []);
});
