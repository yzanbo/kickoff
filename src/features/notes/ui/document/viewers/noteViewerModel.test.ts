import assert from "node:assert/strict";
import { test } from "vitest";
import type { NoteEntry } from "@shared/notes/types";
import { isTextViewer, noteFileVersion, noteRawUrl, noteViewerOf } from "./noteViewerModel";

test("noteViewerOf: 画像・PDF・動画・音声はそのまま表示し、ノート・文字のファイル・CSV は編集の部品（部品のまだない Office などは文字のファイルとして読んでみる）", () => {
  assert.equal(noteViewerOf("資料/図.PNG"), "image");
  assert.equal(noteViewerOf("図.svg"), "image");
  assert.equal(noteViewerOf("仕様.pdf"), "pdf");
  assert.equal(noteViewerOf("録画.mov"), "video");
  assert.equal(noteViewerOf("会議.m4a"), "audio");
  for (const path of ["メモ.md", "ページ.html"]) assert.equal(noteViewerOf(path), "document", path);
  for (const path of ["表.csv", "表.TSV"]) assert.equal(noteViewerOf(path), "csv", path);
  for (const path of ["a.txt", "設定.json", "README", ".env", "a.zip", "文書.docx", "表.xlsx", "発表.pptx", "書類.pages"]) assert.equal(noteViewerOf(path), "text", path);
});

test("isTextViewer: 編集の部品で開くのはノート・文字のファイル・CSV だけ", () => {
  assert.deepEqual(
    (["document", "text", "csv", "image", "pdf", "video", "audio"] as const).filter(isTextViewer),
    ["document", "text", "csv"],
  );
});

test("noteFileVersion: 一覧のその行の時刻が版。読み終えた一覧になければ missing、読み終えるまではどちらも分からない", () => {
  const entries: NoteEntry[] = [
    { path: "図", dir: true, modified_at: "2026-12-01T00:00:00.000Z" },
    { path: "図/a.png", dir: false, modified_at: "2026-12-03T01:02:03.456Z" },
  ];
  assert.deepEqual(noteFileVersion(entries, "図/a.png"), { version: "2026-12-03T01:02:03.456Z", missing: false });
  assert.deepEqual(noteFileVersion(entries, "図/b.png"), { version: null, missing: true });
  // 同じ名前のフォルダはファイルとみなさない
  assert.deepEqual(noteFileVersion(entries, "図"), { version: null, missing: true });
  assert.deepEqual(noteFileVersion(undefined, "図/a.png"), { version: null, missing: false });
});

test("noteRawUrl: そのまま流す口へ段ごとに URL の形にし、版をクエリに付ける（AI に見せないノートは別の口）", () => {
  assert.equal(noteRawUrl("http://x", 3, "notes", "資料/a #1.png", null), "http://x/api/projects/3/note/raw/%E8%B3%87%E6%96%99/a%20%231.png");
  assert.equal(noteRawUrl("http://x", 3, "notes", "a.mp4", "2026-12-03T01:02:03.456Z"), "http://x/api/projects/3/note/raw/a.mp4?v=2026-12-03T01%3A02%3A03.456Z");
  assert.equal(noteRawUrl("http://x", 3, "ai_hidden", "b.pdf", "t"), "http://x/api/projects/3/note/ai-hidden/raw/b.pdf?v=t");
});
