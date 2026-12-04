import assert from "node:assert/strict";
import { test } from "vitest";
import type { NoteEntry } from "@shared/notes/types";
import { noteHitRow, paletteNoteRows } from "./paletteNoteModel";

const entry = (path: string, dir = false): NoteEntry => ({ path, dir, modified_at: "2026-12-01T00:00:00.000Z" });
const owner = (id: number) => (id === 1 ? "kickoff" : "共通のノート");

test("⌘K のノートの行: AI に見せないノートも出し、印（右の薄い文の頭）と置き場を持ち、同じパスのふつうのノートと key で分ける。フォルダ・ノートでないファイルは出さない", () => {
  const rows = paletteNoteRows(
    [
      { projectId: 1, area: "notes", entries: [entry("鍵"), entry("鍵/銀行.md"), entry("画像.png")] },
      { projectId: 1, area: "ai_hidden", entries: [entry("鍵", true), entry("鍵/銀行.md"), entry("アカウント.html")] },
      { projectId: 2, area: "ai_hidden", entries: [entry("合言葉.md")] },
    ],
    owner,
  );
  assert.deepEqual(
    rows.map((r) => [r.key, r.label, r.text, r.hint, r.area]),
    [
      ["note-1-鍵/銀行.md", "銀行.md", "鍵/銀行.md", "鍵 · kickoff", "notes"],
      ["note-ai_hidden-1-鍵/銀行.md", "銀行.md", "鍵/銀行.md", "AI に見せないノート · 鍵 · kickoff", "ai_hidden"],
      ["note-ai_hidden-1-アカウント.html", "アカウント.html", "アカウント.html", "AI に見せないノート · kickoff", "ai_hidden"],
      ["note-ai_hidden-2-合言葉.md", "合言葉.md", "合言葉.md", "AI に見せないノート · 共通のノート", "ai_hidden"],
    ],
  );
  assert.equal(new Set(rows.map((r) => r.key)).size, rows.length);
});

test("⌘K のノート内の文言: 見つかった行は置き場と行を持ち、AI に見せないノートには印を付ける", () => {
  const hit = { project_id: 1, path: "鍵/銀行.md", line: 3, text: "暗証は 1234", match_start: 0, match_end: 2 };
  const hidden = noteHitRow({ ...hit, area: "ai_hidden" }, "kickoff");
  assert.deepEqual([hidden.key, hidden.hint, hidden.area, hidden.line, hidden.path], ["mt-ai_hidden-1-鍵/銀行.md-3", "AI に見せないノート · 銀行.md:3 · kickoff", "ai_hidden", 3, "鍵/銀行.md"]);
  const plain = noteHitRow({ ...hit, area: "notes" }, "kickoff");
  assert.deepEqual([plain.key, plain.hint, plain.area], ["mt-1-鍵/銀行.md-3", "銀行.md:3 · kickoff", "notes"]);
});
