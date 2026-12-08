import assert from "node:assert/strict";
import { test } from "vitest";
import type { NoteEntry } from "@shared/notes/types";
import { isTextViewer, noteFileVersion, noteRawUrl, noteSharesWithAi, noteViewerOf, offersQuickLook } from "./noteViewerModel";

test("noteViewerOf: 画像・PDF・動画・音声・Office はそのまま表示し、iWork と古い形式はクイックルックの案内、ノート・文字のファイル・CSV・draw.io の図は編集の部品", () => {
  assert.equal(noteViewerOf("資料/図.PNG"), "image");
  assert.equal(noteViewerOf("図.svg"), "image");
  assert.equal(noteViewerOf("仕様.pdf"), "pdf");
  assert.equal(noteViewerOf("録画.mov"), "video");
  assert.equal(noteViewerOf("会議.m4a"), "audio");
  for (const path of ["メモ.md", "ページ.html"]) assert.equal(noteViewerOf(path), "document", path);
  for (const path of ["表.csv", "表.TSV"]) assert.equal(noteViewerOf(path), "csv", path);
  for (const path of ["構成.drawio", "図.dio"]) assert.equal(noteViewerOf(path), "drawio", path);
  for (const path of ["a.txt", "設定.json", "README", ".env", "a.zip"]) assert.equal(noteViewerOf(path), "text", path);
  assert.equal(noteViewerOf("文書.DOCX"), "docx");
  assert.equal(noteViewerOf("表.xlsx"), "xlsx");
  assert.equal(noteViewerOf("発表.pptx"), "pptx");
  for (const path of ["書類.pages", "表.numbers", "発表.key", "古い.doc", "古い.xls", "古い.ppt", "a.rtf", "マクロ.xlsm"]) assert.equal(noteViewerOf(path), "quicklook", path);
});

const ALL_VIEWERS = ["document", "text", "csv", "drawio", "image", "pdf", "video", "audio", "docx", "pptx", "xlsx", "quicklook"] as const;

test("isTextViewer: 編集の部品で開くのはノート・文字のファイル・CSV・draw.io の図だけ", () => {
  assert.deepEqual(ALL_VIEWERS.filter(isTextViewer), ["document", "text", "csv", "drawio"]);
});

test("noteSharesWithAi: ノートのチャットなど AI に渡す操作はどの種類にも出し、AI に見せないノートと隠しファイル（隠しフォルダの中も）には出さない", () => {
  for (const path of ["メモ.md", "表.csv", "図.png", "仕様.pdf", "表.xlsx", "録画.mov", "書類.pages", "a.zip"]) assert.equal(noteSharesWithAi("notes", path), true, path);
  for (const path of [".env", "資料/.メモ.md", ".隠し/図.png"]) assert.equal(noteSharesWithAi("notes", path), false, path);
  assert.equal(noteSharesWithAi("ai_hidden", "図.png"), false);
});

test("offersQuickLook: 見出しに「クイックルックで見る」を置くのは Office とクイックルックの案内だけ（読めなかったときの案内には置かない）", () => {
  const frames = ["image", "pdf", "video", "audio", "docx", "pptx", "xlsx", "quicklook", "binary", "tooLarge"] as const;
  assert.deepEqual(frames.filter(offersQuickLook), ["docx", "pptx", "xlsx", "quicklook"]);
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

test("noteRawUrl: そのまま流すルートへ階層ごとに URL の形にし、版をクエリに付ける（AI に見せないノートは別のルート）", () => {
  assert.equal(noteRawUrl("http://x", 3, "notes", "資料/a #1.png", null), "http://x/api/projects/3/note/raw/%E8%B3%87%E6%96%99/a%20%231.png");
  assert.equal(noteRawUrl("http://x", 3, "notes", "a.mp4", "2026-12-03T01:02:03.456Z"), "http://x/api/projects/3/note/raw/a.mp4?v=2026-12-03T01%3A02%3A03.456Z");
  assert.equal(noteRawUrl("http://x", 3, "ai_hidden", "b.pdf", "t"), "http://x/api/projects/3/note/ai-hidden/raw/b.pdf?v=t");
});
