import assert from "node:assert/strict";
import { test } from "vitest";
import type { NoteEntry } from "@shared/notes/types";
import { existingCandidate, relocatedNotePath } from "./noteRelocateModel";

const entry = (path: string, dir = false): NoteEntry => ({ path, dir, modified_at: "2026-12-10T00:00:00Z" });
const entries = [entry("_tasks", true), entry("_tasks/0007_新しい名前", true), entry("_tasks/0007_新しい名前/新しい名前.md"), entry("_tasks/0007_新しい名前/図", true)];
const relocate = (path: string) => (path.startsWith("_tasks/0007_前の名前") ? ["_tasks/0007_新しい名前/新しい名前.md", "_tasks/0007_新しい名前/前の名前.md"] : []);

test("existingCandidate: 一覧にある最初の候補（ファイルだけのときはフォルダを飛ばす。一覧がまだなら null）", () => {
  assert.equal(existingCandidate(["ない.md", "_tasks/0007_新しい名前/図", "_tasks/0007_新しい名前/新しい名前.md"], entries, false)?.path, "_tasks/0007_新しい名前/図");
  assert.equal(existingCandidate(["ない.md", "_tasks/0007_新しい名前/図", "_tasks/0007_新しい名前/新しい名前.md"], entries, true)?.path, "_tasks/0007_新しい名前/新しい名前.md");
  assert.equal(existingCandidate(["_tasks/0007_新しい名前/新しい名前.md"], undefined, true), null);
});

test("relocatedNotePath: 一覧にないノートだけを、一覧にある候補へ付け替える（読み終える前・一覧にある・「.」で始まる名前はそのまま）", () => {
  assert.equal(relocatedNotePath("_tasks/0007_前の名前/前の名前.md", entries, relocate), "_tasks/0007_新しい名前/新しい名前.md");
  assert.equal(relocatedNotePath("_tasks/0007_前の名前/前の名前.md", undefined, relocate), null);
  assert.equal(relocatedNotePath("_tasks/0007_新しい名前/新しい名前.md", entries, relocate), null);
  assert.equal(relocatedNotePath("_tasks/0007_前の名前/.kickoff-task.json", entries, relocate), null);
  assert.equal(relocatedNotePath("メモ/ない.md", entries, relocate), null);
});
