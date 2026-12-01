import { test } from "vitest";
import assert from "node:assert/strict";
import { allNotesFoldKey, allNotesMoveTargets, allNotesSections, type AllNotesSection } from "./allNotesModel";

const projects = [
  { id: 3, name: "アプリ" },
  { id: 1, name: "メモ帳" },
];
const common = { projectId: 9, title: "共通のノート" };
const find = (sections: AllNotesSection[], projectId: number, area: AllNotesSection["area"] = "notes") => sections.find((s) => s.projectId === projectId && s.area === area)!;

test("allNotesSections: いちばん上に共通のノート（開く）、その下にプロジェクトを渡した順で（閉じる）", () => {
  const sections = allNotesSections(common, projects, false);
  assert.deepEqual(
    sections.map((s) => [s.projectId, s.title, s.common, s.foldKey, s.defaultOpen]),
    [
      [9, "共通のノート", true, "common", true],
      [3, "アプリ", false, "p3", false],
      [1, "メモ帳", false, "p1", false],
    ],
  );
});

test("allNotesSections: AI に見せないノートを使えるなら、それぞれのふつうのノートの欄のすぐ上に置く（初めは閉じる）", () => {
  const sections = allNotesSections(common, projects.slice(0, 1), true);
  assert.deepEqual(
    sections.map((s) => [s.projectId, s.area, s.title, s.foldKey, s.defaultOpen]),
    [
      [9, "ai_hidden", "AI に見せないノート（共通のノート）", "hcommon", false],
      [9, "notes", "共通のノート", "common", true],
      [3, "ai_hidden", "AI に見せないノート（アプリ）", "hp3", false],
      [3, "notes", "アプリ", "p3", false],
    ],
  );
});

test("allNotesSections: 共通のノートが使えなければプロジェクトだけ、プロジェクトがなければ共通のノートだけ", () => {
  assert.deepEqual(
    allNotesSections(null, projects, false).map((s) => s.projectId),
    [3, 1],
  );
  assert.deepEqual(
    allNotesSections(common, [], false).map((s) => s.projectId),
    [9],
  );
});

test("allNotesMoveTargets: ふつうのノートは自分の欄を除いたすべてのふつうのノートの欄（共通のノートとプロジェクトで文を分ける）", () => {
  const sections = allNotesSections(common, projects, true);
  assert.deepEqual(allNotesMoveTargets(sections, find(sections, 3)), [
    { projectId: 9, area: "notes", name: "共通のノート", label: "共通のノートへ移す" },
    { projectId: 1, area: "notes", name: "メモ帳", label: "「メモ帳」のノートへ移す" },
  ]);
  assert.deepEqual(
    allNotesMoveTargets(sections, find(sections, 9)).map((t) => t.projectId),
    [3, 1],
  );
  // AI に見せないノートは、ほかのプロジェクトの AI に見せないノートへは動かさない
  assert.equal(
    allNotesMoveTargets(sections, find(sections, 3, "ai_hidden")).some((t) => t.area === "ai_hidden"),
    false,
  );
});

test("allNotesFoldKey: 共通のノートは 1 つのキー、プロジェクトは id ごと。AI に見せないノートは頭に h", () => {
  assert.equal(allNotesFoldKey(9, true, "notes"), "common");
  assert.equal(allNotesFoldKey(3, false, "notes"), "p3");
  assert.equal(allNotesFoldKey(3, false, "ai_hidden"), "hp3");
});
