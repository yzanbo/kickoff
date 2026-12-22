// 押せるファイルの説明の文
import assert from "node:assert/strict";
import { test } from "vitest";
import { chatFileTitle, fileLinkTitle, type ChatFileLinks } from "./fileLinks";

test("fileLinkTitle: 開き先ごとの文。開く範囲ではその名前を出し、差分には触れない", () => {
  assert.equal(fileLinkTitle({ place: null, toolPanelFiles: false }, "a.ts"), "a.ts（右クリックでパスのコピーなど）");
  assert.equal(fileLinkTitle({ place: "scope", scopeLabel: "タスク関連ウィンドウ", toolPanelFiles: true }, "a.ts", { diff: true }), "a.ts をタスク関連ウィンドウで開く（右クリックでほかの開き方）");
  assert.equal(fileLinkTitle({ place: "window", toolPanelFiles: false }, "a.ts"), "a.ts を別ウィンドウで開く（右クリックでパスのコピーなど）");
  assert.match(fileLinkTitle({ place: "toolPanel", toolPanelFiles: true }, "a.ts", { diff: true }), /^a\.ts をツールパネルで開く（変わっていれば差分。⌘クリック/);
});

test("chatFileTitle: ファイルの画面がない（共通のチャット）なら、⌘クリックに触れない", () => {
  const links: ChatFileLinks = { root: "/repo", open: () => {}, openInEditor: null, openChanges: () => {}, place: "window", showMenu: () => {} };
  assert.doesNotMatch(chatFileTitle(links, "a.ts"), /⌘クリック/);
  assert.match(chatFileTitle({ ...links, openInEditor: () => {} }, "a.ts"), /⌘クリック/);
});
