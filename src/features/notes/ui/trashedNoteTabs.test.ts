import assert from "node:assert/strict";
import { test, vi } from "vitest";
import { notifyUnsavedChange } from "@/foundation/ui/document/unsaved";
import { openDirtyDocument } from "@/foundation/ui/testing/openUnsaved";
import { openTab, panelKey, panelStateOf, windowScope } from "@/features/panel/ui";
import { useTestPanelStore } from "@/features/panel/ui/testing";
import { noteDocKey } from "./noteLeave";
import { noteTabOf } from "./notePanel";
import { closeTrashedNoteTabs } from "./trashedNoteTabs";

const panel = panelKey("win", windowScope(1, "x"));
const paths = () => panelStateOf(panel).tabs.flatMap((t) => (t.kind === "note" ? [t.path] : []));

function setup(...open: string[]) {
  useTestPanelStore();
  for (const path of open) openTab(panel, noteTabOf({ chatId: null, projectId: 1, area: "notes", path }));
}
/** ノートを読む API の応答（ゴミ箱に入ったままなら 404） */
const stubNote = (gone: boolean) => {
  const fetch = vi.fn(async () => (gone ? Response.json({ error: "ありません" }, { status: 404 }) : Response.json({ content: "", hash: "h" })));
  vi.stubGlobal("fetch", fetch);
  return fetch;
};

test("closeTrashedNoteTabs: フォルダの中のノートを閉じ、書きかけのあるものは捨てるまで残す", async () => {
  setup("_tasks/a.md", "_tasks/b.md", "c.md");
  stubNote(true);
  const doc = openDirtyDocument({ key: noteDocKey(1, "notes", "_tasks/b.md") });
  closeTrashedNoteTabs(1, "notes", "_tasks");
  assert.deepEqual(paths(), ["_tasks/b.md", "c.md"]);
  notifyUnsavedChange();
  assert.deepEqual(paths(), ["_tasks/b.md", "c.md"]);
  doc.text = doc.saved;
  notifyUnsavedChange();
  await vi.waitFor(() => assert.deepEqual(paths(), ["c.md"]));
});

test("closeTrashedNoteTabs: 待っている間にゴミ箱から戻したノートは、保存しても閉じない", async () => {
  setup("a.md");
  const fetch = stubNote(false);
  const doc = openDirtyDocument({ key: noteDocKey(1, "notes", "a.md") });
  closeTrashedNoteTabs(1, "notes", "a.md");
  doc.text = doc.saved;
  notifyUnsavedChange();
  await vi.waitFor(() => assert.equal(fetch.mock.calls.length, 1));
  await fetch.mock.results[0]?.value;
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(paths(), ["a.md"]);
});
