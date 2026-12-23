import assert from "node:assert/strict";
import { test } from "vitest";
import { DESIGN_FILE, OLD_DESIGN_FILES } from "./names";
import { DESIGN_RULES, FOLLOW_DESIGN } from "./promptRules";

test("設計の決まりと、設計書に従う文は、いまの名前と前の名前の全部を指す（前の名前の設計書しかないタスクでも見つけられるように）", () => {
  for (const text of [DESIGN_RULES, FOLLOW_DESIGN]) for (const name of [DESIGN_FILE, ...OLD_DESIGN_FILES]) assert.ok(text.includes(name), name);
});

test("設計の決まり: 長期運用を考慮すること・設計書の始めの進みと番号・仕様書の印と「なし」・「戻して」・点検・コードを変えないことを書く", () => {
  assert.ok(DESIGN_RULES.startsWith("長期運用を考慮して設計します。"));
  for (const words of ["コードは変えません", "「進み: 設計 1・書いている途中」", "「点検中」「終えた」", "同じ番号のまま", "印「（設計 1）」", "「設計 1: なし」", "「戻して」と頼まれたら", "別のエージェント"])
    assert.ok(DESIGN_RULES.includes(words), words);
});
