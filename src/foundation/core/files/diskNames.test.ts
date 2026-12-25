// ディスクに書いてある名前を引く（本物のフォルダで）
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { nameOnDisk, withParentOnDisk } from "./diskNames";

test("nameOnDisk: 大文字・小文字、濁点の分け方、「ß」と「SS」の違いは、ディスクの名前にする。なければ null", async () => {
  const dir = tempDir();
  const design = "デザイン".normalize("NFD");
  for (const name of ["UI", design, "straße"]) fs.mkdirSync(path.join(dir, name));
  assert.equal(await nameOnDisk(dir, "ui"), "UI");
  assert.equal(await nameOnDisk(dir, "デザイン"), design);
  assert.equal(await nameOnDisk(dir, "STRASSE"), "straße");
  assert.equal(await nameOnDisk(dir, "UI"), "UI");
  assert.equal(await nameOnDisk(dir, "ない"), null);
});

test("withParentOnDisk: 親のフォルダだけを直す。最後の名前・まだないフォルダ・「..」のあるパスはそのまま", async () => {
  const root = tempDir();
  fs.mkdirSync(path.join(root, "UI", "Parts"), { recursive: true });
  assert.equal(await withParentOnDisk(root, "ui/parts/案.md"), "UI/Parts/案.md");
  assert.equal(await withParentOnDisk(root, "ui/parts"), "UI/parts");
  assert.equal(await withParentOnDisk(root, "ui/ない/parts/案.md"), "UI/ない/parts/案.md");
  assert.equal(await withParentOnDisk(root, "ui/../案.md"), "ui/../案.md");
  assert.equal(await withParentOnDisk(root, "ui"), "ui");
});
