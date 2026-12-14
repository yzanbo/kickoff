import assert from "node:assert/strict";
import { test } from "vitest";
import { placeLabel } from "./places";

test("placeLabel: プロジェクトのノート・AI に見せないノート・共通のノート", () => {
  assert.equal(placeLabel({ kind: "notes", project_id: 1 }, "kickoff"), "kickoff のノート");
  assert.equal(placeLabel({ kind: "hidden", project_id: 1 }, "kickoff"), "kickoff の AI に見せないノート");
  assert.equal(placeLabel({ kind: "common" }, ""), "共通のノート");
});
