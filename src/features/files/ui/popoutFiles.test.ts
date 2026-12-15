import assert from "node:assert/strict";
import { test } from "vitest";
import { fileLinksFor } from "./links/useFileLinks";
import { popoutFileLinks } from "./PopoutFiles";

const files = { files: ["README.md", "src/a.ts"], ignored: [], empty_dirs: [], truncated: false };

test("popoutFileLinks: canWindow の有無と noDock に応じて place・openInWindow・openInEditor をそろえる", () => {
  const base = fileLinksFor({ files, root: "/repo", projectId: 1, worktree: undefined, chatId: 2, common: false, setting: "toolPanel", canWindow: true });

  const normalWindow = popoutFileLinks(base, { chatId: 2, projectId: 1, canWindow: true });
  assert.equal(normalWindow.place, "window");
  assert.notEqual(normalWindow.openInWindow, null);
  assert.notEqual(normalWindow.openInEditor, null);

  // 別ウィンドウを開けない環境ではツールパネルへ倒し、openInWindow を null にする
  const fallbackToolPanel = popoutFileLinks(base, { chatId: 2, projectId: 1, canWindow: false });
  assert.equal(fallbackToolPanel.place, "toolPanel");
  assert.equal(fallbackToolPanel.openInWindow, null);
  assert.notEqual(fallbackToolPanel.openInEditor, null);

  // 共通チャット（noDock: 1）ではツールパネルのファイルを開けず、別ウィンドウ不可なら place も null
  const commonWindow = popoutFileLinks(base, { chatId: 2, projectId: 3, noDock: 1, canWindow: true });
  assert.equal(commonWindow.place, "window");
  assert.equal(commonWindow.openInEditor, null);
  assert.notEqual(commonWindow.openInWindow, null);

  const commonNoWindow = popoutFileLinks(base, { chatId: 2, projectId: 3, noDock: 1, canWindow: false });
  assert.equal(commonNoWindow.place, null);
  assert.equal(commonNoWindow.openInEditor, null);
  assert.equal(commonNoWindow.openInWindow, null);
});
