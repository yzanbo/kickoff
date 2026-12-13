import assert from "node:assert/strict";
import { test } from "vitest";
import type { NameMatch } from "./nameMatch";
import { compareNameRank, type NameRank } from "./nameRank";

const rank = (kind: NameMatch["kind"], score: number, first?: boolean): NameRank => ({ match: { kind, score: kind === "exact" ? 100 : score }, score, ...(first === undefined ? {} : { first }) });
const sorted = (ranks: readonly NameRank[]) => [...ranks].sort(compareNameRank);

test("compareNameRank: 名前がぴったりのものは並べる点数によらず先、続けて点数の高い順", () => {
  const exact = rank("exact", 100);
  const boosted = rank("prefix", 130);
  const plain = rank("prefix", 85);
  assert.deepEqual(sorted([plain, boosted, exact]), [exact, boosted, plain]);
});

test("compareNameRank: ぴったりどうしは first の印を点数より先に見て、ぴったりでなければ印を見ない", () => {
  const mine = rank("exact", 100, true);
  const other = rank("exact", 130);
  assert.deepEqual(sorted([other, mine]), [mine, other]);
  const loose = rank("prefix", 80, true);
  const strong = rank("prefix", 110);
  assert.deepEqual(sorted([loose, strong]), [strong, loose]);
});

test("compareNameRank: 同じ合い方・同じ点数なら 0（続きは呼び手が決める）", () => {
  assert.equal(compareNameRank(rank("substring", 45), rank("substring", 45)), 0);
  assert.equal(compareNameRank(rank("exact", 100, true), rank("exact", 100, true)), 0);
});
