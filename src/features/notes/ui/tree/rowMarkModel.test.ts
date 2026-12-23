import assert from "node:assert/strict";
import { test } from "vitest";
import type { NoteRowMark } from "@/features/notes/ui/noteAddons";
import { rowMarksOf } from "./rowMarkModel";

const live: NoteRowMark = { path: "録音/午後/午後.md", kind: "live", label: "録音中" };
const busy: NoteRowMark = { path: "録音/午前/午前.md", kind: "busy", label: "話者を分析中" };
const rows = (marks: NoteRowMark[], open: string[]) => Object.fromEntries([...rowMarksOf(marks, (f) => open.includes(f))].map(([row, m]) => [row, m.kind]));

test("rowMarksOf: 親がすべて開いていればノートの行、閉じていれば見えているいちばん近い親の行に出す", () => {
  assert.deepEqual(rows([live], ["録音", "録音/午後"]), { "録音/午後/午後.md": "live" });
  assert.deepEqual(rows([live], ["録音"]), { "録音/午後": "live" });
  // 閉じた親の中で開いたままのフォルダは見えない
  assert.deepEqual(rows([live], ["録音/午後"]), { 録音: "live" });
  assert.deepEqual(rows([{ ...live, path: "午後.md" }], []), { "午後.md": "live" });
});

test("rowMarksOf: 同じ行に重なったら、渡す順によらず録音中を出す", () => {
  assert.deepEqual(rows([busy, live], []), { 録音: "live" });
  assert.deepEqual(rows([live, busy], []), { 録音: "live" });
  assert.deepEqual(rows([live, busy], ["録音"]), { "録音/午後": "live", "録音/午前": "busy" });
});
