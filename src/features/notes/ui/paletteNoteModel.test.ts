import assert from "node:assert/strict";
import { test } from "vitest";
import { joinNamings } from "@shared/foundation/pathNames";
import type { NoteEntry } from "@shared/notes/types";
import { noteHitRow, paletteNoteRows } from "./paletteNoteModel";

const entry = (path: string, dir = false): NoteEntry => ({ path, dir, modified_at: "2026-12-01T00:00:00.000Z" });
const naming = joinNamings([{ label: (path) => (path === "_design" ? "_設計" : null), title: (path) => (path === "_design/design.md" ? "0142 設計" : null) }]);
const owner = (id: number) => (id === 1 ? "kickoff" : "共通のノート");

test("⌘K のノートの行: AI に見せないノートも出し、印（右の薄い文の頭）と置き場を持ち、同じパスのふつうのノートと key で分ける。フォルダ・ノートでないファイルは出さない", () => {
  const rows = paletteNoteRows(
    [
      { projectId: 1, area: "notes", entries: [entry("鍵"), entry("鍵/銀行.md"), entry("画像.png")] },
      { projectId: 1, area: "ai_hidden", entries: [entry("鍵", true), entry("鍵/銀行.md"), entry("暗証番号.html")] },
      { projectId: 2, area: "ai_hidden", entries: [entry("合言葉.md")] },
    ],
    owner,
    naming,
  );
  assert.deepEqual(
    rows.map((r) => [r.key, r.label, r.text, r.hint, r.area]),
    [
      ["note-1-鍵/銀行.md", "銀行.md", "鍵/銀行.md", "鍵 · kickoff", "notes"],
      ["note-ai_hidden-1-鍵/銀行.md", "銀行.md", "鍵/銀行.md", "AI に見せないノート · 鍵 · kickoff", "ai_hidden"],
      ["note-ai_hidden-1-暗証番号.html", "暗証番号.html", "暗証番号.html", "AI に見せないノート · kickoff", "ai_hidden"],
      ["note-ai_hidden-2-合言葉.md", "合言葉.md", "合言葉.md", "AI に見せないノート · 共通のノート", "ai_hidden"],
    ],
  );
  assert.equal(new Set(rows.map((r) => r.key)).size, rows.length);
});

test("⌘K のノートの行: 決まった名前は読み替えて見せ、本当のパスでも画面の名前でも探せる", () => {
  const [row] = paletteNoteRows([{ projectId: 1, area: "notes", entries: [entry("_design/design.md")] }], owner, naming);
  assert.deepEqual([row?.label, row?.hint, row?.path], ["0142 設計", "_設計 · kickoff", "_design/design.md"]);
  assert.equal(row?.text, "_design/design.md _設計/design.md");
  // 置き場によっては読み替えない（読み替えに、置き場も渡す）
  const [hidden] = paletteNoteRows([{ projectId: 1, area: "ai_hidden", entries: [entry("_design/design.md")] }], owner, { label: (path, place) => (place === "notes" ? naming.label(path) : null), title: (path, place) => (place === "notes" ? naming.title(path) : null) });
  assert.deepEqual([hidden?.label, hidden?.text], ["design.md", "_design/design.md"]);
});

test("⌘K のノート内の文言: 見つかった行は置き場と行を持ち、AI に見せないノートには印を付ける", () => {
  const hit = { project_id: 1, path: "鍵/銀行.md", line: 3, text: "暗証は 1234", match_start: 0, match_end: 2 };
  const hidden = noteHitRow({ ...hit, area: "ai_hidden" }, "kickoff", naming);
  assert.deepEqual([hidden.key, hidden.hint, hidden.area, hidden.line, hidden.path], ["mt-ai_hidden-1-鍵/銀行.md-3", "AI に見せないノート · 銀行.md:3 · kickoff", "ai_hidden", 3, "鍵/銀行.md"]);
  const plain = noteHitRow({ ...hit, area: "notes" }, "kickoff", naming);
  assert.deepEqual([plain.key, plain.hint, plain.area], ["mt-1-鍵/銀行.md-3", "銀行.md:3 · kickoff", "notes"]);
});
