import { test } from "vitest";
import assert from "node:assert/strict";
import { allNotesFoldKey, allNotesMoveTargets, allNotesOwners, allNotesSections, newNoteSectionKey, type AllNotesSection } from "./allNotesModel";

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

test("allNotesSections: AI に見せないノートを使えるなら、それぞれのふつうのノートの欄のすぐ前に置く（持ち主の見出しの中の行なので名前は「AI に見せないノート」だけ。初めは閉じる）", () => {
  const sections = allNotesSections(common, projects.slice(0, 1), true);
  assert.deepEqual(
    sections.map((s) => [s.projectId, s.area, s.title, s.foldKey, s.defaultOpen]),
    [
      [9, "ai_hidden", "AI に見せないノート", "hcommon", false],
      [9, "notes", "共通のノート", "common", true],
      [3, "ai_hidden", "AI に見せないノート", "hp3", false],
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

test("allNotesMoveTargets: 自分の欄を除いた動かせる欄（ふつうのノートどうしと、同じプロジェクトの AI に見せないノート。共通のノートとプロジェクトで文を分ける）", () => {
  const sections = allNotesSections(common, projects, true);
  assert.deepEqual(allNotesMoveTargets(sections, find(sections, 3)), [
    { projectId: 9, area: "notes", name: "共通のノート", label: "共通のノートへ移す" },
    { projectId: 3, area: "ai_hidden", name: "AI に見せないノート", label: "AI に見せないノートへ移す" },
    { projectId: 1, area: "notes", name: "メモ帳", label: "「メモ帳」のノートへ移す" },
  ]);
  assert.deepEqual(
    allNotesMoveTargets(sections, find(sections, 9)).map((t) => [t.projectId, t.area]),
    [[9, "ai_hidden"], [3, "notes"], [1, "notes"]],
  );
  // AI に見せないノートは同じプロジェクトのふつうのノートとの間だけ（ふつうのノートの欄からも、同じプロジェクトの分だけ出す）
  assert.deepEqual(allNotesMoveTargets(sections, find(sections, 3, "ai_hidden")), [{ projectId: 3, area: "notes", name: "アプリ", label: "「アプリ」のノートへ移す" }]);
  assert.deepEqual(
    allNotesMoveTargets(sections, find(sections, 1)).filter((t) => t.area === "ai_hidden"),
    [{ projectId: 1, area: "ai_hidden", name: "AI に見せないノート", label: "AI に見せないノートへ移す" }],
  );
});

test("allNotesMoveTargets: AI に見せないノートが使えない間は、ふつうのノートの欄にだけ同じ持ち主の「AI に見せないノートへ移す」を押せない形で添える", () => {
  const sections = allNotesSections(common, projects, false);
  assert.deepEqual(allNotesMoveTargets(sections, find(sections, 1), true).at(-1), { projectId: 1, area: "ai_hidden", name: "AI に見せないノート", label: "AI に見せないノートへ移す", disabled: true });
  assert.equal(allNotesMoveTargets(sections, find(sections, 1)).some((t) => t.area === "ai_hidden"), false);
});

test("allNotesOwners: 持ち主ごとに、見出しのふつうのノートの欄と中の AI に見せないノートの欄（使えなければ null）を並びのまま組む", () => {
  assert.deepEqual(
    allNotesOwners(allNotesSections(common, projects.slice(0, 1), true)).map((o) => [o.notes.projectId, o.notes.area, o.hidden?.projectId, o.hidden?.area]),
    [
      [9, "notes", 9, "ai_hidden"],
      [3, "notes", 3, "ai_hidden"],
    ],
  );
  assert.deepEqual(
    allNotesOwners(allNotesSections(common, projects, false)).map((o) => [o.notes.projectId, o.hidden]),
    [
      [9, null],
      [3, null],
      [1, null],
    ],
  );
});

test("allNotesFoldKey: 共通のノートは 1 つのキー、プロジェクトは id ごと。AI に見せないノートは頭に h", () => {
  assert.equal(allNotesFoldKey(9, true, "notes"), "common");
  assert.equal(allNotesFoldKey(3, false, "notes"), "p3");
  assert.equal(allNotesFoldKey(3, false, "ai_hidden"), "hp3");
});

test("newNoteSectionKey: 選んでいる欄 → 表示中のノートの欄 → いちばん上のふつうのノートの欄（AI に見せないノートの欄は飛ばす）", () => {
  const sections = allNotesSections(common, projects, true);
  assert.equal(newNoteSectionKey(sections, "1:ai_hidden", { projectId: 3, area: "notes" }), "1:ai_hidden");
  assert.equal(newNoteSectionKey(sections, null, { projectId: 3, area: "notes" }), "3:notes");
  assert.equal(newNoteSectionKey(sections, null, null), "9:notes");
  // 共通のノートを使えなければ、いちばん上のプロジェクト
  assert.equal(newNoteSectionKey(allNotesSections(null, projects, true), null, null), "3:notes");
});

test("newNoteSectionKey: 並んでいない欄（消えたプロジェクト・使えなくなった置き場）は選ばず、欄がなければ null", () => {
  const sections = allNotesSections(common, projects, false);
  assert.equal(newNoteSectionKey(sections, "7:notes", { projectId: 3, area: "ai_hidden" }), "9:notes");
  assert.equal(newNoteSectionKey([], "3:notes", { projectId: 3, area: "notes" }), null);
});
