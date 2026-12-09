import assert from "node:assert/strict";
import { test } from "vitest";
import { largestNumber, resolveFolders, type ScannedFolder } from "./folders";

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
  // 番号のないフォルダはタスクにしない（取り込み待ちにも出さない）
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

test("いちばん大きい番号は、名前の頭と控えの両方から", () => {
  assert.equal(largestNumber([folder("0003_a"), folder("名前だけ")], new Map([["名前だけ", 12]])), 12);
  assert.equal(largestNumber([], new Map()), 0);
});
