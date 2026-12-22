import assert from "node:assert/strict";
import { test } from "vitest";
import { fileLinkPlaceOf, fileOpenItems, resolveSideEditorOpener } from "./linkPlace";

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

test("fileOpenItems: ツールパネルのファイルで開く・別ウィンドウで開くの 2 つ（開けない場所は省く）", () => {
  const open = () => {};
  const placesOf = (openInEditor: (() => void) | null, openInWindow: (() => void) | null) => fileOpenItems({ open, openInEditor, openInWindow }).map((i) => i.place);
  assert.deepEqual(placesOf(open, open), ["toolPanel", "window"]);
  assert.deepEqual(placesOf(open, null), ["toolPanel"]);
  assert.deepEqual(placesOf(null, open), ["window"]);
  assert.deepEqual(placesOf(null, null), []);
});

test("fileOpenItems: 開く範囲の中では、その範囲と、名指しのツールパネル（共通のチャットは範囲だけ）", () => {
  const open = () => {};
  const labelsOf = (openInToolPanel: (() => void) | null) => fileOpenItems({ scope: { label: "範囲", openInToolPanel }, open, openInEditor: null, openInWindow: null }).map((i) => i.label);
  assert.deepEqual(labelsOf(open), ["範囲で開く", "ツールパネルのファイルで開く"]);
  assert.deepEqual(labelsOf(null), ["範囲で開く"]);
});

test("resolveSideEditorOpener: 共通チャットまたは noDock ではリンク読込中でもフォールバックを出さない", () => {
  const fromLinks = () => {};
  const fallback = () => {};
  assert.equal(resolveSideEditorOpener({ links: { openInEditor: fromLinks }, common: false, fallback }), fromLinks);
  assert.equal(resolveSideEditorOpener({ links: undefined, common: false, fallback }), fallback);
  assert.equal(resolveSideEditorOpener({ links: { openInEditor: null }, common: false, fallback }), null);
  assert.equal(resolveSideEditorOpener({ links: undefined, common: true, fallback }), null);
  assert.equal(resolveSideEditorOpener({ links: undefined, common: false, noDock: 1, fallback }), null);
  assert.equal(resolveSideEditorOpener({ links: { openInEditor: fromLinks }, common: false, noDock: 1, fallback }), null);
});
