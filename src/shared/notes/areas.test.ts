import assert from "node:assert/strict";
import { test } from "vitest";
import { isUnder, remapPrefix } from "@shared/foundation/path";
import { areaField, areaOrNotes, noteKeyPath, noteOfKeyPath, readNoteArea } from "./areas";

test("noteKeyPath: ふつうのノートはパスのまま、AI に見せないノートは頭に .ai_hidden/ を付け、noteOfKeyPath で戻る", () => {
  assert.equal(noteKeyPath("notes", "設計/DB.md"), "設計/DB.md");
  assert.equal(noteKeyPath("ai_hidden", "設計/DB.md"), ".ai_hidden/設計/DB.md");
  assert.equal(noteKeyPath("ai_hidden", ""), ".ai_hidden");
  for (const [area, path] of [["notes", "a.md"], ["ai_hidden", "a/b.md"], ["ai_hidden", ""], ["notes", ""]] as const) assert.deepEqual(noteOfKeyPath(noteKeyPath(area, path)), { area, path });
});

test("noteKeyPath: フォルダの中か・付け替えは置き場をまたがない", () => {
  assert.equal(isUnder(noteKeyPath("ai_hidden", "設計/a.md"), noteKeyPath("ai_hidden", "設計")), true);
  assert.equal(isUnder(noteKeyPath("ai_hidden", "設計/a.md"), noteKeyPath("notes", "設計")), false);
  assert.equal(isUnder(noteKeyPath("notes", "設計/a.md"), noteKeyPath("ai_hidden", "設計")), false);
  // ふつうのノートから AI に見せないノートへ動かしたときの付け替え
  assert.equal(remapPrefix(noteKeyPath("notes", "設計/a.md"), noteKeyPath("notes", "設計"), noteKeyPath("ai_hidden", "控え")), ".ai_hidden/控え/a.md");
});

test("areaOrNotes・areaField: 省いた置き場は notes、ふつうのノートは省く", () => {
  assert.equal(areaOrNotes(undefined), "notes");
  assert.equal(areaOrNotes("ai_hidden"), "ai_hidden");
  assert.deepEqual(areaField("notes"), {});
  assert.deepEqual(areaField("ai_hidden"), { area: "ai_hidden" });
  // 外から来た値は置き場でなければ notes
  assert.equal(readNoteArea("ai_hidden"), "ai_hidden");
  assert.equal(readNoteArea("x"), "notes");
  assert.equal(readNoteArea(undefined), "notes");
});
