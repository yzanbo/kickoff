import assert from "node:assert/strict";
import { test } from "vitest";
import { DESIGN_FILE, reviewFilePath } from "./names";
import { DESIGN_RULES, FOLLOW_DESIGN, reviewFileRule } from "./promptRules";

test("設計の決まりと、設計書に従う文・レビューのファイルの決まりは、画面が探す置き場所を指し、フォルダがなければ作らせる", () => {
  for (const text of [DESIGN_RULES, FOLLOW_DESIGN]) assert.ok(text.includes(DESIGN_FILE));
  for (const side of ["spec", "impl"] as const) for (const n of [1, 2]) assert.ok(reviewFileRule(side).includes(`「${reviewFilePath(side, n)}」`));
  for (const text of [DESIGN_RULES, reviewFileRule("spec")]) assert.match(text, /フォルダがなければ作り/);
});

test("設計の決まり: 長期運用を考慮すること・設計書の始めの進みと番号・仕様書の印と「なし」・「戻して」・点検・コードを変えないことを書く", () => {
  assert.ok(DESIGN_RULES.startsWith("長期運用を考慮して設計します。"));
  for (const words of ["コードは変えません", "「進み: 設計 1・書いている途中」", "「点検中」「終えた」", "同じ番号のまま", "印「（設計 1）」", "「設計 1: なし」", "「戻して」と頼まれたら", "別のエージェント"])
    assert.ok(DESIGN_RULES.includes(words), words);
});
