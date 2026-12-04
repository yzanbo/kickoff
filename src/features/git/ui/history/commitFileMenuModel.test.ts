import assert from "node:assert/strict";
import { test } from "vitest";
import { restoreConfirm, restoreRequest } from "./commitFileMenuModel";

const commit = { hash: "0123456789abcdef", parents: ["fedcba9876543210"] };

test("戻すときに送るもの: このコミットのとき・1 つ前のとき。名前の変更は元の名前も、最初のコミットの 1 つ前は null", () => {
  assert.deepEqual(restoreRequest(commit, { path: "a.txt", kind: "M" }, "commit"), { ref: commit.hash, paths: ["a.txt"] });
  assert.deepEqual(restoreRequest(commit, { path: "a.txt", kind: "M" }, "parent"), { ref: "fedcba9876543210", paths: ["a.txt"] });
  assert.deepEqual(restoreRequest(commit, { path: "new.txt", old_path: "old.txt", kind: "R" }, "parent"), { ref: "fedcba9876543210", paths: ["new.txt", "old.txt"] });
  // コピーは元のファイルを変えていないので、元は送らない
  assert.deepEqual(restoreRequest(commit, { path: "copy.txt", old_path: "a.txt", kind: "C" }, "commit").paths, ["copy.txt"]);
  assert.deepEqual(restoreRequest({ hash: "aaaa", parents: [] }, { path: "a.txt", kind: "A" }, "parent"), { ref: null, paths: ["a.txt"] });
});

test("戻す前の確かめ: 消えるもの・戻るものを変更の種類ごとに書く", () => {
  assert.match(restoreConfirm(commit, { path: "a.txt", kind: "D" }, "commit").message, /で消したファイルなので、作業場所の「a.txt」を消します/);
  assert.match(restoreConfirm(commit, { path: "a.txt", kind: "A" }, "parent").message, /で足したファイルなので、作業場所の「a.txt」を消します/);
  assert.match(restoreConfirm(commit, { path: "a.txt", kind: "D" }, "parent").message, /消す前の中身で戻します/);
  assert.match(restoreConfirm(commit, { path: "n.txt", old_path: "o.txt", kind: "R" }, "parent").message, /「o.txt」を 0123456 の前の中身で戻します（「n.txt」は消します）/);
  const modified = restoreConfirm(commit, { path: "src/a.txt", kind: "M" }, "commit");
  assert.equal(modified.title, "「a.txt」をこのコミットのときの中身に戻す");
  assert.equal(modified.confirmLabel, "戻す");
  assert.equal(restoreConfirm(commit, { path: "src/a.txt", kind: "M" }, "parent").confirmLabel, "取り消す");
});
