import assert from "node:assert/strict";
import { test } from "vitest";
import { isHiddenNotePath, isTextNoteKind, noteFileKindOf, textNoteMimeOf } from "./fileKinds";

test("noteFileKindOf: 拡張子で種類を決める（大文字・小文字は問わない）", () => {
  const cases: [string, string][] = [
    ["設計.md", "markdown"],
    ["a/b.MARKDOWN", "markdown"],
    ["資料/ページ.html", "html"],
    ["ページ.HTM", "html"],
    ["表.csv", "csv"],
    ["表.TSV", "csv"],
    ["構成.drawio", "drawio"],
    ["図.DIO", "drawio"],
    ["書き出し.drawio.svg", "image"],
    ["写し.PNG", "image"],
    ["図.jpeg", "image"],
    ["アイコン.ico", "image"],
    ["図.svg", "image"],
    ["仕様.pdf", "pdf"],
    ["録画.MOV", "video"],
    ["録画.webm", "video"],
    ["録音.m4a", "audio"],
    ["録音.flac", "audio"],
    ["文書.docx", "docx"],
    ["表.xlsx", "xlsx"],
    ["発表.pptx", "pptx"],
    ["文書.pages", "quicklook"],
    ["古い.xls", "quicklook"],
    ["マクロ.xlsm", "quicklook"],
    ["設定.json", "text"],
    ["メモ.txt", "text"],
    ["固め.zip", "text"],
  ];
  for (const [path, kind] of cases) assert.equal(noteFileKindOf(path), kind, path);
});

test("noteFileKindOf: 拡張子のない名前・名前の先頭の「.」だけ（.env など）は text。隠しファイルでも拡張子があればその種類", () => {
  assert.equal(noteFileKindOf("Makefile"), "text");
  assert.equal(noteFileKindOf(".env"), "text");
  assert.equal(noteFileKindOf("a/.md"), "text");
  assert.equal(noteFileKindOf("末尾が点."), "text");
  // フォルダの名前の「.」は拡張子にしない
  assert.equal(noteFileKindOf("v1.png/README"), "text");
  assert.equal(noteFileKindOf(".隠し.png"), "image");
});

test("isTextNoteKind: ノート・CSV・draw.io の図・文字のファイルだけが文字のまま読み書きする種類", () => {
  assert.deepEqual(
    ["設計.md", "ページ.html", "表.tsv", "構成.drawio", "設定.json", "写し.png", "仕様.pdf", "録画.mov", "録音.m4a", "文書.docx", "表.xlsx", "発表.pptx", "文書.pages"].filter((p) => isTextNoteKind(noteFileKindOf(p))),
    ["設計.md", "ページ.html", "表.tsv", "構成.drawio", "設定.json"],
  );
});

test("textNoteMimeOf: 文字のまま読み書きする種類だけが写しの MIME を持ち、ほかは null", () => {
  assert.deepEqual(
    ["設計.md", "ページ.html", "表.csv", "構成.drawio", "設定.json", "写し.png", "文書.docx"].map((p) => textNoteMimeOf(noteFileKindOf(p))),
    ["text/markdown", "text/html", "text/csv", "text/xml", "text/plain", null, null],
  );
});

test("isHiddenNotePath: どれかの階層が「.」で始まれば隠しファイル", () => {
  assert.equal(isHiddenNotePath(".DS_Store"), true);
  assert.equal(isHiddenNotePath("資料/.env"), true);
  assert.equal(isHiddenNotePath(".git/config"), true);
  assert.equal(isHiddenNotePath("資料/計画.md"), false);
  assert.equal(isHiddenNotePath("a.b/c.md"), false);
});
