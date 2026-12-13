import assert from "node:assert/strict";
import { test } from "vitest";
import { aiOpenedNoteRecent, noteRecent } from "./noteRecent";

test("aiOpenedNoteRecent: AI が open_note で開いたノートは、ノートのフォルダのノートとして載せる（ほかの種類は null）", () => {
  assert.deepEqual(aiOpenedNoteRecent({ kind: "note", project_id: 4, path: "docs/a.md", place: null, lineage: [] }), noteRecent(4, "notes", "docs/a.md"));
  assert.deepEqual(noteRecent(4, "notes", "docs/a.md"), { kind: "note", id: "notes:docs/a.md", projectId: 4 });
  assert.equal(aiOpenedNoteRecent({ kind: "chat", place: null, lineage: [] }), null);
  assert.equal(aiOpenedNoteRecent({ kind: "file", project_id: 4, worktree: null, path: "a.md", line: null, place: null, lineage: [] }), null);
});
