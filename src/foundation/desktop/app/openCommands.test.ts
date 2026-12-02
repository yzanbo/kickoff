import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { test } from "vitest";
import { existingEntry, existingFile, existingFolder, vscodeFileUrl } from "./openCommands";
import { tempDir } from "@/foundation/core/testing/tempDir";

test("外部のターミナルで開くフォルダ: いまあるフォルダだけ", () => {
  const dir = tempDir();
  assert.equal(existingFolder(dir), dir);
  assert.throws(() => existingFolder(path.join(dir, "nope")), /フォルダが見つかりません/);
  const file = path.join(dir, "a.txt");
  fs.writeFileSync(file, "x");
  assert.throws(() => existingFolder(file), /フォルダが見つかりません/);
});

test("クリップボードに入れるファイル: いまあるファイルだけ（解決したパスを返す。フォルダ・ないパスは断る）", () => {
  const dir = tempDir();
  const file = path.join(dir, "a.mp4");
  fs.writeFileSync(file, "x");
  assert.equal(existingFile(file), file);
  assert.equal(existingFile(path.join(dir, "sub", "..", "a.mp4")), file);
  assert.throws(() => existingFile(dir), /ファイルが見つかりません/);
  assert.throws(() => existingFile(path.join(dir, "nope.mp4")), /ファイルが見つかりません/);
});

test("クイックルックで見る物: いまあるファイルかフォルダ（iWork のパッケージ）。解決したパスを返し、ないパスは断る", () => {
  const dir = tempDir();
  const file = path.join(dir, "書類.pages");
  fs.writeFileSync(file, "x");
  const bundle = path.join(dir, "発表.key");
  fs.mkdirSync(bundle);
  assert.equal(existingEntry(path.join(dir, "sub", "..", "書類.pages")), file);
  assert.equal(existingEntry(bundle), bundle);
  assert.throws(() => existingEntry(path.join(dir, "nope.numbers")), /ファイルが見つかりません/);
});

test("VS Code で開く URL: パスを区切りごとに符号化し（# と ? も）、行は正の数のときだけ添える", () => {
  assert.equal(vscodeFileUrl("/repo/src/a.ts"), "vscode://file/repo/src/a.ts");
  assert.equal(vscodeFileUrl("/repo/src/a.ts", 12), "vscode://file/repo/src/a.ts:12");
  assert.equal(vscodeFileUrl("/repo/src/a.ts", 0), "vscode://file/repo/src/a.ts");
  // encodeURI だと、# と ? が URL の断片・問い合わせとして読まれて開けない
  assert.equal(vscodeFileUrl("/repo/#notes/what?.md", 3), "vscode://file/repo/%23notes/what%3F.md:3");
  assert.equal(vscodeFileUrl("/repo/仕様 書/a b.md"), "vscode://file/repo/%E4%BB%95%E6%A7%98%20%E6%9B%B8/a%20b.md");
  assert.equal(new URL(vscodeFileUrl("/repo/#notes/what?.md")).hash, "");
});
