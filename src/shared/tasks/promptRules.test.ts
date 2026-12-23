import assert from "node:assert/strict";
import { test } from "vitest";
import { DESIGN_FILE, OLD_DESIGN_FILES } from "./names";
import { FOLLOW_DESIGN } from "./promptRules";

test("設計書に従う文は、いまの名前と前の名前の全部を指す（前の名前の設計書しかないタスクでも見つけられるように）", () => {
  for (const name of [DESIGN_FILE, ...OLD_DESIGN_FILES]) assert.ok(FOLLOW_DESIGN.includes(name), name);
});
