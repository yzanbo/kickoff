import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { candidateExists, largestNumber, resolveFolders, scanTaskRoot, type ScannedFolder } from "./folders";

const folder = (name: string): ScannedFolder => ({ name, prefix: /^(\d{4,})_/.exec(name) ? Number(name.slice(0, name.indexOf("_"))) : null });

test("覚えたフォルダがあればそれ。名前が変わっていれば控えの番号、なければ名前の頭の番号で見つけ直す", () => {
  const tasks = [
    { id: 1, number: 1, folder: "0001_そのまま" },
    { id: 2, number: 2, folder: "0002_古い名前" },
    { id: 3, number: 3, folder: "0003_番号を消した" },
    { id: 4, number: 4, folder: "0004_なくなった" },
  ];
  const folders = [folder("0001_そのまま"), folder("0002_新しい名前"), folder("番号のない名前"), folder("テンプレート")];
  const r = resolveFolders(tasks, folders, new Map([["番号のない名前", 3]]));
  assert.equal(r.found.get(1), "0001_そのまま");
  assert.equal(r.found.get(2), "0002_新しい名前");
  assert.equal(r.found.get(3), "番号のない名前");
  assert.equal(r.found.get(4), null);
  // 番号のないフォルダはタスクとして読まない（取り込み待ちにも出さない）
  assert.deepEqual(r.pending, []);
});

test("DB にない番号付きのフォルダは取り込み待ち。同じ番号のタスク・取り込み待ちがあれば取り込めない", () => {
  const tasks = [{ id: 1, number: 63, folder: "0063_正" }];
  const folders = [folder("0063_正"), folder("0063_写し"), folder("0084_新しい"), folder("0085_一つ目"), folder("0085_二つ目")];
  const r = resolveFolders(tasks, folders, new Map());
  assert.equal(r.found.get(1), "0063_正");
  assert.deepEqual(r.pending, [
    { folder: "0063_写し", number: 63, duplicate: true },
    { folder: "0084_新しい", number: 84, duplicate: false },
    { folder: "0085_一つ目", number: 85, duplicate: false },
    { folder: "0085_二つ目", number: 85, duplicate: true },
  ]);
});

test("控えの番号が名前の頭の番号より先（写したフォルダの番号を名前で付け替えても、控えの番号のタスクとして読む）", () => {
  const tasks = [{ id: 1, number: 10, folder: "0010_消えた" }];
  const folders = [folder("0099_写した"), folder("0010_別物")];
  const r = resolveFolders(tasks, folders, new Map([["0099_写した", 10], ["0010_別物", 77]]));
  assert.equal(r.found.get(1), "0099_写した");
  assert.deepEqual(r.pending, [{ folder: "0010_別物", number: 77, duplicate: false }]);
});

test("取り込み待ちは番号を数として並べる（10000 は 9999 の次。控えの番号のものも番号の位置に）", () => {
  const folders = [folder("10000_大きい"), folder("9999_手前"), folder("0002_二"), folder("控えだけ")].sort((a, b) => a.name.localeCompare(b.name));
  const r = resolveFolders([], folders, new Map([["控えだけ", 5]]));
  assert.deepEqual(
    r.pending.map((p) => p.number),
    [2, 5, 9999, 10000],
  );
});

test("いちばん大きい番号は、名前の頭と控えの両方から", () => {
  assert.equal(largestNumber([folder("0003_a"), folder("名前だけ")], new Map([["名前だけ", 12]])), 12);
  assert.equal(largestNumber([], new Map()), 0);
});

test("タスク候補はノートの一覧と同じ順（フォルダを先に・大文字と小文字を区別しない・数は数として）", async () => {
  const root = tempDir();
  const candidateDir = path.join(root, "_candidates");
  for (const rel of ["手順10.md", "手順2.md", "b.md", "A.md", "見出し/案10.md", "見出し/案9.md"]) {
    fs.mkdirSync(path.dirname(path.join(candidateDir, rel)), { recursive: true });
    fs.writeFileSync(path.join(candidateDir, rel), "");
  }
  const scan = await scanTaskRoot(root);
  assert.deepEqual(scan.candidateFiles, ["見出し/案9.md", "見出し/案10.md", "A.md", "b.md", "手順2.md", "手順10.md"]);
  assert.deepEqual(scan.candidateDirs, ["見出し"]);
});

test("タスク候補が 1 つあるかは、置き場を読んだ candidateFiles に入るかと同じ（「.」・リンク・.md 以外・名前の文字の違いは当たらない）", async () => {
  const root = path.join(tempDir(), "_tasks");
  const candidateDir = path.join(root, "_candidates");
  fs.mkdirSync(path.join(candidateDir, "見出し", "下"), { recursive: true });
  fs.mkdirSync(path.join(candidateDir, ".隠し"));
  for (const file of ["案.md", "が.md", "メモ.txt", "見出し/中.md", "見出し/.隠れ.md", "見出し/下/深い.MD", ".隠し/外.md"]) fs.writeFileSync(path.join(candidateDir, file), "");
  fs.symlinkSync(path.join(candidateDir, "案.md"), path.join(candidateDir, "リンク.md"));
  fs.symlinkSync(path.join(candidateDir, "見出し"), path.join(candidateDir, "リンクの見出し"));
  const { candidateFiles } = await scanTaskRoot(root);
  const asked = ["案.md", "が.md", "が.md".normalize("NFD"), "案.MD", "メモ.txt", "見出し", "見出し/中.md", "見出し/.隠れ.md", "見出し/下/深い.MD", ".隠し/外.md", "リンク.md", "リンクの見出し/中.md", "見出し//中.md", "../_candidates/案.md", "ない.md", ""];
  for (const rel of asked) assert.equal(await candidateExists(root, rel), candidateFiles.includes(rel), rel);
  assert.equal(await candidateExists(path.join(tempDir(), "ない"), "案.md"), false);
});
