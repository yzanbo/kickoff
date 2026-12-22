import assert from "node:assert/strict";
import { onTestFinished, test, vi } from "vitest";
import { focusedTabOf, panelKey, panelStateOf } from "@/features/panel/ui";
import { testTabKind, useTestPanelStore } from "@/features/panel/ui/testing";
import { relatedSurface } from "./relatedSurface";
import { openTaskItem, relatedScope, startRelatedWindow } from "./relatedWindow";
import { taskOpenScope } from "./TaskOpenScope";
import { openItemTab } from "./taskItemKinds";

const place = { projectId: 1, number: 134 };
const panel = panelKey("task", relatedScope(place));

/** タスク関連ウィンドウの欄を持つ店（CI は、同じ実行の別のジョブを開き直す） */
function setupPanel() {
  const ci = testTabKind("ciRun", { reopen: (t) => (t.jobId === undefined ? undefined : { kind: "ciRun", fields: { jobId: t.jobId } }) });
  useTestPanelStore({ kinds: [ci, testTabKind("githubItem")], surfaces: [relatedSurface] });
}
const keys = () => panelStateOf(panel).tabs.map((t) => t.key);

test("relatedScope: 番号の一部が同じ別のタスクと、前方一致で取り違えない", () => {
  assert.equal(relatedScope(place).startsWith(relatedScope({ projectId: 1, number: 13 })), false);
  assert.equal(relatedScope({ projectId: 13, number: 4 }).startsWith(relatedScope({ projectId: 1, number: 34 })), false);
});

test("openItemTab: 同じものは 1 つのタブにまとめ、作業場所の違う同じ名前のファイルは分ける", async () => {
  setupPanel();
  openItemTab(panel, 1, { kind: "githubItem", itemKind: "pr", number: 97 });
  openItemTab(panel, 1, { kind: "githubItem", itemKind: "pr", number: 97 });
  openItemTab(panel, 1, { kind: "file", worktree: null, path: "a.ts" });
  openItemTab(panel, 1, { kind: "file", worktree: "/wt", path: "a.ts" });
  await vi.waitFor(() => assert.equal(keys().length, 3));
  assert.equal(new Set(keys()).size, 3);
});

test("openItemTab: 開いている CI の実行の別のジョブは、同じタブで開き直す", () => {
  setupPanel();
  openItemTab(panel, 1, { kind: "ciRun", runId: 5, jobId: 6 });
  openItemTab(panel, 1, { kind: "ciRun", runId: 5, jobId: 7 });
  assert.deepEqual(panelStateOf(panel).tabs.map((t) => t.kind === "ciRun" && t.jobId), [7]);
});

test("openItemTab: ブラウザは、同じ URL から開いたタブがあればそれを表示する", () => {
  setupPanel();
  openItemTab(panel, 1, { kind: "browser", url: "https://example.com/a" });
  openItemTab(panel, 1, { kind: "browser", url: "https://example.com/b" });
  openItemTab(panel, 1, { kind: "browser", url: "https://example.com/a" });
  assert.equal(keys().length, 2);
  assert.equal(focusedTabOf(panelStateOf(panel))?.key, keys()[0]);
});

test("openTaskItem: タスク関連ウィンドウの中からは、ウィンドウを開かずにその欄のタブで開く", () => {
  setupPanel();
  onTestFinished(startRelatedWindow(place));
  openTaskItem(place, null, { kind: "githubItem", itemKind: "issue", number: 3 }, () => assert.fail("いつもの開き先には開かない"));
  assert.equal(keys().length, 1);
});

test("taskOpenScope: 別ウィンドウを開けない所では、何も受けない", () => {
  vi.stubGlobal("window", {});
  assert.equal(taskOpenScope(place, null).accepts({ kind: "githubItem", projectId: 1, itemKind: "pr", number: 97 }), false);
});
