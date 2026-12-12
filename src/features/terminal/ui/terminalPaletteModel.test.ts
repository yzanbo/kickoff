import { test } from "vitest";
import assert from "node:assert/strict";
import { folderTail, terminalRecentRef, terminalsOf, type ShownTerminal } from "./terminalPaletteModel";

const term = (key: string, projectId: number, cwd = "/repo/app"): ShownTerminal => ({ key, projectId, title: `ターミナル · ${key}`, cwd });

test("行のフォルダは最後の名前（ホームの印はそのまま）", () => {
  assert.equal(folderTail("/Users/me/work/alpha-wt-login"), "alpha-wt-login");
  assert.equal(folderTail("/repo/app/"), "app");
  assert.equal(folderTail("~"), "~");
});

test("プロジェクトのターミナルは下のパネルのあとに別ウィンドウ。ほかのプロジェクトのものは入れず、2 か所に見えたシェルは先のほうだけ", () => {
  const bottoms = [
    { panel: "bottom:1", terminals: [term("t1", 1), term("t9", 2)] },
    { panel: "bottom:all", terminals: [term("t2", 1)] },
  ];
  const windows = [
    { window: "/popout/terminal?key=t3", terminal: term("t3", 1) },
    { window: "/popout/terminal?key=t1", terminal: term("t1", 1) },
  ];
  assert.deepEqual(
    terminalsOf(1, bottoms, windows).map((p) => [p.terminal.key, p.place]),
    [
      ["t1", { kind: "bottom", panel: "bottom:1" }],
      ["t2", { kind: "bottom", panel: "bottom:all" }],
      ["t3", { kind: "window", window: "/popout/terminal?key=t3" }],
    ],
  );
  assert.deepEqual(terminalsOf(3, bottoms, windows), []);
});

test("最近開いたものの形は、シェルのキーとプロジェクト", () => {
  assert.deepEqual(terminalRecentRef(2, "t5"), { kind: "terminal", id: "t5", projectId: 2 });
});
