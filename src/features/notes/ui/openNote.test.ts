import { test } from "vitest";
import assert from "node:assert/strict";
import { noteOpenWay, noteShowPlace, type NoteOpenWay, type NoteShowPlace } from "./openNote";

const base = { place: "side", canPopout: true, chatId: 5, hasDraftSide: false, inPopout: false, fromNoteChat: false } as const;

// チャットからノートを開く先の 6 つの分かれ道（上から順に当てはまるもの）
const cases: [string, Partial<Parameters<typeof noteOpenWay>[0]>, NoteOpenWay][] = [
  ["設定が別ウィンドウなら別ウィンドウ", { place: "window" }, "window"],
  ["別ウィンドウを開けなければ別ウィンドウにしない", { place: "window", canPopout: false }, "rootSide"],
  ["送る前の新しいチャットならその下書きのタブの右の欄", { chatId: null, hasDraftSide: true }, "draftSide"],
  ["別ウィンドウの中ならメインのウィンドウに頼む", { inPopout: true }, "mainWindow"],
  ["ノートのチャットからならノートのタブ", { fromNoteChat: true }, "noteTab"],
  ["ふつうのチャットからなら、いちばん上の親の右の欄", {}, "rootSide"],
  ["チャットが分からなければノートのタブ", { chatId: null }, "noteTab"],
];

for (const [name, at, want] of cases) {
  test(`noteOpenWay: ${name}`, () => {
    assert.equal(noteOpenWay({ ...base, ...at }), want);
  });
}

// チャットからでなくノートを開く先（全ノートの画面・プロジェクトの画面・全プロジェクトの画面 × 共通のノートか）
const showCases: [string, Parameters<typeof noteShowPlace>, NoteShowPlace][] = [
  ["全ノートの画面ならふつうのノートもその中", ["allNotes", false, "notes"], "allNotes"],
  ["全ノートの画面なら共通のノートもその中", ["allNotes", true, "notes"], "allNotes"],
  ["プロジェクトを見ていればふつうのノートはそのプロジェクトのノートのタブ", ["project", false, "notes"], "project"],
  ["プロジェクトを見ていれば共通のノートは見ているプロジェクトのノートのタブ", ["project", true, "notes"], "host"],
  ["全プロジェクトの画面ならふつうのノートはそのプロジェクトのノートのタブ", ["none", false, "notes"], "project"],
  ["全プロジェクトの画面なら共通のノートは全ノートの画面", ["none", true, "notes"], "allNotes"],
  ["全ノートの画面なら AI に見せないノートもその中", ["allNotes", false, "ai_hidden"], "allNotes"],
  ["AI に見せないノートは ?note= を使わず、そのプロジェクトのノートのタブの右の欄に直に開く", ["none", false, "ai_hidden"], "host"],
  ["共通の AI に見せないノートは、プロジェクトを見ていればそのノートのタブ", ["project", true, "ai_hidden"], "host"],
  ["共通の AI に見せないノートは、見ていなければ全ノートの画面", ["none", true, "ai_hidden"], "allNotes"],
];

for (const [name, args, want] of showCases) {
  test(`noteShowPlace: ${name}`, () => {
    assert.equal(noteShowPlace(...args), want);
  });
}
