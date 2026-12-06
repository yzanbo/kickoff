import assert from "node:assert/strict";
import { test } from "vitest";
import { browserTab, noteTab } from "@/features/panel/ui/tabData";
import type { PanelTab } from "@/features/panel/ui/panelTypes";
import { takeClosedTab, type ClosedTab } from "./closedTabs";

const note = (path: string) => noteTab({ chatId: null, projectId: 1, path });
const closed = (panel: string, tab: PanelTab, index = 0): ClosedTab => ({ panel, tab, paneId: "pane:0", index });
const keep = (tab: PanelTab) => tab;

test("takeClosedTab: その欄で最後に閉じたタブから。ほかの欄の覚えは残す", () => {
  const a = closed("side:1", note("a.md"));
  const b = closed("bottom:1", browserTab("https://example.com"));
  const c = closed("side:1", note("c.md"), 2);
  const first = takeClosedTab([a, b, c], "side:1", keep);
  assert.equal(first.found?.tab.key, c.tab.key);
  assert.equal(first.found?.entry.index, 2);
  assert.deepEqual(first.rest, [a, b]);
  const second = takeClosedTab(first.rest, "side:1", keep);
  assert.equal(second.found?.tab.key, a.tab.key);
  assert.deepEqual(second.rest, [b]);
  assert.deepEqual(takeClosedTab(second.rest, "side:1", keep), { found: null, rest: [b] });
});

test("takeClosedTab: 開き直せない覚えは捨てて、その前に閉じたタブへ進む。restore が返したタブを開く", () => {
  const a = closed("side:1", note("a.md"));
  const gone = closed("side:1", note("gone.md"));
  const renamed = note("renamed.md");
  const { found, rest } = takeClosedTab([a, gone], "side:1", (tab) => (tab.key === gone.tab.key ? null : renamed));
  assert.equal(found?.tab, renamed);
  assert.equal(found?.entry, a);
  assert.deepEqual(rest, []);
});
