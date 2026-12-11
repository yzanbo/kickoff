import assert from "node:assert/strict";
import { test } from "vitest";
import type { GitCommit } from "@shared/git/types";
import { compareOfPair, compareTitle, fileAtMessage, pickDetailFile } from "./commitDetailModel";

const commit = (hash: string, subject: string): GitCommit => ({ hash, parents: [], author: "a", email: "a@example.com", date: "2026-01-01T00:00:00Z", refs: [], subject });

test("比べる両端: 表の並び（新しい順）の 2 つを、古い方 → 新しい方にする。履歴の見方の行の文は短い番号と件名、作業場所はそう書く", () => {
  const newer = commit("bbbbbbbbbb", "新しい");
  const older = commit("aaaaaaaaaa", "古い");
  const pair = compareOfPair([newer, older]);
  assert.equal(pair.from, older);
  assert.equal(pair.to, newer);
  assert.equal(compareTitle(pair), "aaaaaaa「古い」 → bbbbbbb「新しい」");
  assert.equal(compareTitle({ from: older, to: null }), "aaaaaaa「古い」 → いまの作業場所（コミットしていない変更も含む）");
});

test("最初に出すファイル: 望むパスがあればそれ、なければ 1 つ目。まだ読んでいなければなし", () => {
  const files = [
    { path: "a.txt", kind: "M" as const },
    { path: "b.txt", kind: "A" as const },
  ];
  assert.equal(pickDetailFile(files, "b.txt"), files[1]);
  assert.equal(pickDetailFile(files, "gone.txt"), files[0]);
  assert.equal(pickDetailFile(files, undefined), files[0]);
  assert.equal(pickDetailFile([], "a.txt"), undefined);
  assert.equal(pickDetailFile(undefined, "a.txt"), undefined);
});

test("ファイル全体を出せないときの文: 消したファイル・バイナリ・大きいファイル。出せるなら null", () => {
  const at = { content: "x", binary: false, truncated: false, exists: true };
  assert.equal(fileAtMessage(at), null);
  assert.match(fileAtMessage({ ...at, exists: false }) ?? "", /消したファイル/);
  assert.match(fileAtMessage({ ...at, binary: true }) ?? "", /バイナリ/);
  assert.match(fileAtMessage({ ...at, truncated: true }) ?? "", /大きい/);
});
