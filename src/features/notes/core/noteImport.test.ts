// Finder から入れるときの、別のディスク（一時フォルダでは作れないので、名前の変更が EXDEV で失敗する形を渡す）と、写して確かめる部分（copyVerified・treeSize）
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import { makeProject } from "@shared/projects/testing";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { copyVerified, treeSize } from "./importCopy";
import { createNoteImport } from "./noteImport";

/** 名前の変更が code で失敗する（別のディスクなど） */
const failingRename = (code: string) => async () => {
  throw Object.assign(new Error(code), { code });
};

/** ノートのフォルダ（root）と外のフォルダ、偽のノートの API で作った入れる関数 */
function importWith(rename: (from: string, to: string) => Promise<void>) {
  const root = tempDir();
  const outside = tempDir();
  const notified: string[][] = [];
  const importNotes = createNoteImport({
    notes: { writableDir: async () => root, refuseTarget: () => {}, imported: (_project, items) => void notified.push(items.map((i) => i.path)), trash: async () => "trash-id" },
    trashByUser: async () => "trash-id",
    noteRoots: () => [],
    rename,
  });
  return { root, outside, notified, run: (sources: string[], copy = false) => importNotes(makeProject(1), { sources, dir: null, copy }, "user") };
}

test("別のディスク（EXDEV）: 写して確かめ、元はコアで消さずに macOS のゴミ箱へ頼むものとして返す（フォルダも）", async () => {
  const { root, outside, notified, run } = importWith(failingRename("EXDEV"));
  const file = path.join(outside, "録画.mov");
  fs.writeFileSync(file, "movie");
  const folder = path.join(outside, "写真");
  fs.mkdirSync(path.join(folder, "中"), { recursive: true });
  fs.writeFileSync(path.join(folder, "中", "1.jpg"), "jpg");

  const result = await run([file, folder]);
  assert.deepEqual(result.imported, [
    { path: "録画.mov", dir: false },
    { path: "写真", dir: true },
  ]);
  assert.deepEqual(result.trash_sources, [file, folder]);
  assert.deepEqual(result.failed, []);
  assert.equal(fs.readFileSync(path.join(root, "録画.mov"), "utf8"), "movie");
  assert.equal(fs.readFileSync(path.join(root, "写真", "中", "1.jpg"), "utf8"), "jpg");
  // 元は残る（画面が macOS のゴミ箱へ入れる。入れられなければ写しただけになる）
  assert.equal(fs.existsSync(file), true);
  assert.equal(fs.existsSync(path.join(folder, "中", "1.jpg")), true);
  assert.deepEqual(notified, [["録画.mov", "写真"]]);
});

test("元の場所を書き換えられない（EACCES・EPERM・EROFS）も写して元を返す。ほかの失敗は飛ばして理由を返し、写しを残さない。copy なら元を返さない", async () => {
  for (const code of ["EACCES", "EPERM", "EROFS"]) {
    const { root, outside, run } = importWith(failingRename(code));
    const file = path.join(outside, "a.txt");
    fs.writeFileSync(file, "a");
    const result = await run([file]);
    assert.deepEqual(result.trash_sources, [file], code);
    assert.equal(fs.readFileSync(path.join(root, "a.txt"), "utf8"), "a", code);
  }
  const { root, outside, notified, run } = importWith(failingRename("ENOSPC"));
  const file = path.join(outside, "b.txt");
  fs.writeFileSync(file, "b");
  const result = await run([file]);
  assert.deepEqual(result.imported, []);
  assert.deepEqual(result.failed, [{ source: file, message: "ENOSPC" }]);
  assert.deepEqual(fs.readdirSync(root), []);
  assert.deepEqual(notified, []);
  // 写すときは名前の変更を使わず、元を返さない
  const copied = await run([file], true);
  assert.deepEqual(copied.trash_sources, []);
  assert.equal(fs.readFileSync(path.join(root, "b.txt"), "utf8"), "b");
  assert.equal(fs.existsSync(file), true);
});

test("treeSize: 中のファイルの数と大きさの合計（フォルダそのものは数えない・リンクはたどらない）", async () => {
  const dir = tempDir();
  fs.mkdirSync(path.join(dir, "a", "b"), { recursive: true });
  fs.writeFileSync(path.join(dir, "a", "1.txt"), "12345");
  fs.writeFileSync(path.join(dir, "a", "b", "2.txt"), "12");
  fs.symlinkSync("1.txt", path.join(dir, "a", "link"));
  assert.deepEqual(await treeSize(path.join(dir, "a", "1.txt")), { files: 1, bytes: 5 });
  assert.deepEqual(await treeSize(path.join(dir, "a")), { files: 3, bytes: 5 + 2 + "1.txt".length });
});

test("copyVerified: 写したものが元と合わなければ、写しを消して失敗にする（元はそのまま）。写し方の失敗も同じ", async () => {
  const dir = tempDir();
  const from = path.join(dir, "元");
  fs.mkdirSync(from);
  fs.writeFileSync(path.join(from, "a.bin"), "0123456789");
  const to = path.join(dir, "写し");
  // 途中で切れた写し（大きさが合わない）
  const truncated = async (src: string, dest: string) => {
    fs.mkdirSync(dest);
    fs.writeFileSync(path.join(dest, "a.bin"), fs.readFileSync(path.join(src, "a.bin")).subarray(0, 4));
  };
  await assert.rejects(copyVerified(from, to, truncated), /写したものが元と合いません/);
  assert.equal(fs.existsSync(to), false);
  // 書きかけを作ってから失敗した写し方
  const broken = async (_src: string, dest: string) => {
    fs.mkdirSync(dest);
    throw new Error("ディスクがいっぱいです");
  };
  await assert.rejects(copyVerified(from, to, broken), /ディスクがいっぱいです/);
  assert.equal(fs.existsSync(to), false);
  assert.equal(fs.readFileSync(path.join(from, "a.bin"), "utf8"), "0123456789");
  // 本物の写し方なら同じになる
  await copyVerified(from, to);
  assert.deepEqual(await treeSize(to), await treeSize(from));
});
