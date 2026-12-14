import assert from "node:assert/strict";
import { test } from "vitest";
import { startRows } from "./paletteModel";

const projects = [
  { id: 1, name: "kickoff" },
  { id: 2, name: "site" },
];

test("始める行: 前回の置き場所 → ツールバーのプロジェクトのノート → ほか（共通・プロジェクトの順にノートと AI に見せないノート）。キーは前回の行だけ", () => {
  const rows = startRows({ projects, common: true, hidden: true, last: { kind: "notes", project_id: 2 }, viewing: 1, hotkey: "⌃⌥⌘R" });
  assert.deepEqual(
    rows.map((r) => [r.key, r.detail, r.keys]),
    [
      ["notes-2", "site のノート", "⌃⌥⌘R"],
      ["notes-1", "kickoff のノート", null],
      ["common", "共通のノート", null],
      ["hidden-1", "kickoff の AI に見せないノート", null],
      ["hidden-2", "site の AI に見せないノート", null],
    ],
  );
  assert.equal(rows[0].projectName, "site");
  assert.equal(rows[2].projectName, null);
});

test("始める行: 前回が AI に見せないノートなら先頭に置くがキーは出さない（キーでは録らない）。使えない欄は出さない", () => {
  const rows = startRows({ projects, common: false, hidden: true, last: { kind: "hidden", project_id: 1 }, viewing: null, hotkey: "⌃⌥⌘R" });
  assert.equal(rows[0].key, "hidden-1");
  assert.equal(rows.every((r) => r.keys === null), true);
  assert.equal(rows.some((r) => r.key === "common"), false);
  assert.deepEqual(
    startRows({ projects, common: true, hidden: false, last: null, viewing: 9, hotkey: "x" }).map((r) => r.key),
    ["common", "notes-1", "notes-2"],
  );
});
