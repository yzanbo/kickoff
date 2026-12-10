import assert from "node:assert/strict";
import { test } from "vitest";
import type { NoteEntry } from "@shared/notes/types";
import { existingCandidate, relocatedNotePath } from "./noteRelocateModel";

const entry = (path: string, dir = false): NoteEntry => ({ path, dir, modified_at: "2026-12-10T00:00:00Z" });
const entries = [entry("タスク", true), entry("タスク/0007_新しい名前", true), entry("タスク/0007_新しい名前/新しい名前.md"), entry("タスク/0007_新しい名前/図", true)];
const relocate = (path: string) => (path.startsWith("タスク/0007_前の名前") ? ["タスク/0007_新しい名前/新しい名前.md", "タスク/0007_新しい名前/前の名前.md"] : []);

test("existingCandidate: 一覧にある最初の候補（ファイルだけのときはフォルダを飛ばす。一覧がまだなら null）", () => {
  assert.equal(existingCandidate(["ない.md", "タスク/0007_新しい名前/図", "タスク/0007_新しい名前/新しい名前.md"], entries, false)?.path, "タスク/0007_新しい名前/図");
  assert.equal(existingCandidate(["ない.md", "タスク/0007_新しい名前/図", "タスク/0007_新しい名前/新しい名前.md"], entries, true)?.path, "タスク/0007_新しい名前/新しい名前.md");
  assert.equal(existingCandidate(["タスク/0007_新しい名前/新しい名前.md"], undefined, true), null);
});

test("relocatedNotePath: 一覧にないノートだけを、一覧にある候補へ付け替える（読み終える前・一覧にある・「.」で始まる名前はそのまま）", () => {
  assert.equal(relocatedNotePath("タスク/0007_前の名前/前の名前.md", entries, relocate), "タスク/0007_新しい名前/新しい名前.md");
  assert.equal(relocatedNotePath("タスク/0007_前の名前/前の名前.md", undefined, relocate), null);
  assert.equal(relocatedNotePath("タスク/0007_新しい名前/新しい名前.md", entries, relocate), null);
  assert.equal(relocatedNotePath("タスク/0007_前の名前/.kickoff-task.json", entries, relocate), null);
  assert.equal(relocatedNotePath("メモ/ない.md", entries, relocate), null);
});
