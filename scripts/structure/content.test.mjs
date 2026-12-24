import assert from "node:assert/strict";
import { test } from "vitest";
import { checkPatterns } from "./content.mjs";

const sources = new Map([
  ["src/core/clock.ts", "const a = Date.now();"],
  ["src/core/fixed.ts", "const a = clock.now();"],
  ["src/core/clock.test.ts", "const a = Date.now();"],
  ["src/ui/clock.ts", "const a = Date.now();"],
]);
/** src/core だけを見る決まり（テストは見ない）に allow を付けたときの違反 */
const violationsWith = (allow) =>
  checkPatterns(sources, { tests: ["**/*.test.ts"], patterns: [{ name: "no-raw-clock", files: ["src/core/**"], allow, forbid: [{ member: "Date.now" }], message: "時計は k.clock を通す" }] }).map((v) => v.key);

test("要る例外: 何も言わない（まとめて書いた glob も）", () => {
  assert.deepEqual(violationsWith(["src/core/clock.ts"]), []);
  assert.deepEqual(violationsWith(["src/core/**"]), []);
});

test("要らない例外: 直したあとに残った・決まりの範囲の外・テスト・ないファイルの allow を教える", () => {
  for (const glob of ["src/core/fixed.ts", "src/ui/clock.ts", "src/core/clock.test.ts", "src/core/gone.ts"]) {
    assert.deepEqual(violationsWith(["src/core/clock.ts", glob]), [`pattern:no-raw-clock:allow:${glob}`], glob);
  }
});

test("codeOnly: text だけの決まりでも、文書と CSS は見ない", () => {
  const texts = new Map(["src/core/a.ts", "src/core/a.css", "src/core/AGENTS.md"].map((file) => [file, "reorder"]));
  const found = (codeOnly) => checkPatterns(texts, { patterns: [{ name: "no-reorder", files: ["src/core/**"], codeOnly, forbid: [{ text: "reorder" }], message: "書かない" }] }).map((v) => v.key);
  assert.deepEqual(found(true), ["pattern:no-reorder:src/core/a.ts"]);
  assert.equal(found(false).length, 3);
});
