import assert from "node:assert/strict";
import { test } from "vitest";
import { settingsRows, type SettingsRowsInput } from "./settingsRowsModel";

const sections: SettingsRowsInput["sections"] = [
  { scope: "app", id: "display", label: "表示", words: ["ひょうじ"] },
  { scope: "app", id: "snippets", label: "定型文", words: ["ていけいぶん"] },
  { scope: "project", id: "basic", label: "基本情報", words: ["きほんじょうほう"], common: true },
  { scope: "project", id: "snippets", label: "定型文", words: ["ていけいぶん"], common: true },
  { scope: "project", id: "github", label: "GitHub", words: ["github"] },
];
const items: SettingsRowsInput["items"] = [
  { scope: "app", section: "display", id: "settings.theme", label: "テーマ", words: ["theme"] },
  { scope: "project", section: "basic", id: "notes.noteDir", label: "ノートフォルダ", words: ["notes"] },
  { scope: "project", section: "basic", id: "projects.color", label: "色", words: ["いろ"], common: true },
  // 入る節が登録されていない項目は出さない
  { scope: "app", section: "gone", id: "x.lost", label: "迷子", words: [] },
];
const projects: SettingsRowsInput["projects"] = [
  { id: 1, name: "kickoff", common: false },
  { id: 2, name: "pinshot", common: false },
  { id: 3, name: "共通", common: true },
];
const summary = (input: Partial<SettingsRowsInput>) => {
  const rows = settingsRows({ sections, items, projects, projectId: 1, ...input });
  return [...rows.items.map((r) => [r.label, r.hint, "打てば出す"]), ...rows.recentRows.map((r) => [r.label, r.hint, "最近だけ"])];
};

test("設定の行: アプリの設定の節と項目、ツールバーのプロジェクトの設定（打てば出す）、ほかのプロジェクトの設定（最近開いたものにだけ）。項目の右には入っている節の名前", () => {
  assert.deepEqual(summary({}), [
    ["表示", "設定", "打てば出す"],
    ["定型文", "設定", "打てば出す"],
    ["テーマ", "設定の「表示」", "打てば出す"],
    ["基本情報", "kickoff の設定", "打てば出す"],
    ["定型文", "kickoff の設定", "打てば出す"],
    ["GitHub", "kickoff の設定", "打てば出す"],
    ["ノートフォルダ", "kickoff の設定の「基本情報」", "打てば出す"],
    ["色", "kickoff の設定の「基本情報」", "打てば出す"],
    ["基本情報", "pinshot の設定", "最近だけ"],
    ["定型文", "pinshot の設定", "最近だけ"],
    ["GitHub", "pinshot の設定", "最近だけ"],
    ["ノートフォルダ", "pinshot の設定の「基本情報」", "最近だけ"],
    ["色", "pinshot の設定の「基本情報」", "最近だけ"],
    // 共通は共通に出す節と項目だけ（GitHub・ノートフォルダは出さない）
    ["基本情報", "共通の設定", "最近だけ"],
    ["定型文", "共通の設定", "最近だけ"],
    ["色", "共通の設定の「基本情報」", "最近だけ"],
  ]);
});

test("設定の行: ツールバーのプロジェクトが共通ならそれを打てば出し、なければプロジェクトの設定はどれも最近開いたものにだけ", () => {
  const common = summary({ projectId: 3 }).filter(([, , shown]) => shown === "打てば出す");
  assert.deepEqual(common.slice(3), [
    ["基本情報", "共通の設定", "打てば出す"],
    ["定型文", "共通の設定", "打てば出す"],
    ["色", "共通の設定の「基本情報」", "打てば出す"],
  ]);
  assert.deepEqual(
    summary({ projectId: undefined }).filter(([, hint, shown]) => shown === "打てば出す" && hint !== "設定" && !hint.startsWith("設定の")),
    [],
  );
});

test("設定の行: 同じ名前の節もアプリとプロジェクトで別の行・別の最近開いたもの。鍵はどれも重ならない", () => {
  const { items: typed, recentRows } = settingsRows({ sections, items, projects, projectId: 1 });
  const rows = [...typed, ...recentRows];
  const snippets = rows.filter((r) => r.label === "定型文").slice(0, 2);
  assert.deepEqual(
    snippets.map((r) => [r.projectId, r.recent]),
    [
      [null, { kind: "settings", id: "snippets", projectId: null }],
      [1, { kind: "settings", id: "snippets", projectId: 1 }],
    ],
  );
  const theme = rows.find((r) => r.item === "settings.theme");
  assert.deepEqual([theme?.section, theme?.recent], ["display", { kind: "settingsItem", id: "settings.theme", projectId: null }]);
  assert.equal(new Set(rows.map((r) => r.key)).size, rows.length);
  assert.equal(new Set(rows.map((r) => JSON.stringify([r.recent.kind, r.recent.projectId, r.recent.id]))).size, rows.length);
});
