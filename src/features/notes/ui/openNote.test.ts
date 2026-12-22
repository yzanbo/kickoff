import { test } from "vitest";
import assert from "node:assert/strict";
import type { OpenTarget } from "@/foundation/ui/navigation/open";
import { noteOpenWay, noteShowPlace, openNoteIn, type NoteOpenWay, type NoteShowPlace } from "./openNote";

const base = { place: "side", canPopout: true, chatId: 5, hasDraftSide: false, inPopout: false, fromNoteChat: false } as const;

// チャットからノートを開く先の 6 つの分かれ道（上から順に当てはまるもの）
const cases: [string, Partial<Parameters<typeof noteOpenWay>[0]>, NoteOpenWay][] = [
  ["設定が別ウィンドウなら別ウィンドウ", { place: "window" }, "window"],
  ["別ウィンドウを開けなければ別ウィンドウにしない", { place: "window", canPopout: false }, "rootSide"],
  ["送る前の新しいチャットならその下書きのタブの右の欄", { chatId: null, hasDraftSide: true }, "draftSide"],
  ["別ウィンドウの中ならメインのウィンドウに頼む", { inPopout: true }, "mainWindow"],
  ["ノートのチャットからならツールパネルのノート", { fromNoteChat: true }, "toolPanel"],
  ["ふつうのチャットからなら、いちばん上の親の右の欄", {}, "rootSide"],
  ["チャットが分からなければツールパネルのノート", { chatId: null }, "toolPanel"],
];

for (const [name, at, want] of cases) {
  test(`noteOpenWay: ${name}`, () => {
    assert.equal(noteOpenWay({ ...base, ...at }), want);
  });
}

// チャットからでなくノートを開く先（全ノートの画面・プロジェクトの画面・全プロジェクトの画面 × 共通のノートか）
const showCases: [string, Parameters<typeof noteShowPlace>, NoteShowPlace][] = [
  ["全ノートの画面ならふつうのノートもその中", ["allNotes", false], "allNotes"],
  ["全ノートの画面なら共通のノートもその中", ["allNotes", true], "allNotes"],
  ["プロジェクトを見ていればふつうのノートはそのプロジェクトのツールパネル", ["project", false], "project"],
  ["プロジェクトを見ていれば共通のノートは見ているプロジェクトのツールパネル", ["project", true], "host"],
  ["全プロジェクトの画面ならふつうのノートはそのプロジェクトのツールパネル", ["none", false], "project"],
  ["全プロジェクトの画面なら共通のノートは全ノートの画面", ["none", true], "allNotes"],
];

for (const [name, args, want] of showCases) {
  test(`noteShowPlace: ${name}`, () => {
    assert.equal(noteShowPlace(...args), want);
  });
}

test("openNoteIn: 押した所の開く範囲が受けるノートは、チャットの設定によらずその範囲で開く", () => {
  const got: OpenTarget[] = [];
  openNoteIn({ label: "範囲", accepts: () => true, open: (target) => void got.push(target) }, { projectId: 1, path: "a.md", chatId: 5 });
  assert.deepEqual(got, [{ kind: "note", projectId: 1, path: "a.md" }]);
});
