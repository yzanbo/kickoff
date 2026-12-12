import assert from "node:assert/strict";
import { test } from "vitest";
import { idleRows, RECENT_HEADING } from "./idleModel";
import type { PaletteItem } from "./paletteItem";

const row = (key: string, extra: Partial<PaletteItem> = {}): PaletteItem => ({ key, label: key, text: key, hint: "", icon: null, ...extra });

test("idleRows: 最近開いたものの下に見出しごとの行。recentOnly の行は見出しの下に出さない", () => {
  const recent = [row("view-1-changes"), row("allview-github", { recentOnly: true })];
  const screens = [row("view-1-browser"), row("view-1-changes"), row("view-2-files", { recentOnly: true })];
  const { items, heads } = idleRows(recent, [{ id: "view", heading: "このプロジェクトの画面", rows: screens }]);
  // 最近開いたものと同じ画面も、見出しの下にもう一度出す（鍵は重ならない）
  assert.deepEqual(
    items.map((i) => i.key),
    ["view-1-changes", "allview-github", "view-idle-view-1-browser", "view-idle-view-1-changes"],
  );
  assert.deepEqual([...heads], [
    [0, RECENT_HEADING],
    [2, "このプロジェクトの画面"],
  ]);
});

test("idleRows: 最近開いたものがなければ見出しの下だけ、行のない見出しは出さない", () => {
  const { items, heads } = idleRows([], [
    { id: "view", heading: "このプロジェクトの画面", rows: [row("a")] },
    { id: "other", heading: "空", rows: [row("b", { recentOnly: true })] },
  ]);
  assert.deepEqual(
    items.map((i) => i.key),
    ["view-idle-a"],
  );
  assert.deepEqual([...heads], [[0, "このプロジェクトの画面"]]);
});
