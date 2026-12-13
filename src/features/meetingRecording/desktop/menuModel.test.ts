import assert from "node:assert/strict";
import { test } from "vitest";
import type { MenubarHelperMenuItem } from "@shared/notifications/menubarHelper";
import { recordingMenuItems } from "./menuModel";
import type { RecorderSession } from "./recorderModel";

const recording: RecorderSession = { id: "r1", pid: 1, phase: "recording", elapsedMs: 60_000, elapsedAt: 0, question: null };
/** 行を「文 | 右の文 | 選んだときの ID」で見る */
const view = (items: MenubarHelperMenuItem[]) => items.map((i) => (i.kind === "item" ? `${i.title} | ${i.detail ?? "-"} | ${i.id ?? "-"}` : i.kind));

test("メニューバーの行: 録音していなければ出さない", () => {
  assert.deepEqual(recordingMenuItems({ session: null, now: 0, place: null, coreDown: false }), []);
});

test("メニューバーの行: 録っている間は経過と置き場所と「止める」、問いがあれば「続ける」も出す", () => {
  assert.deepEqual(view(recordingMenuItems({ session: recording, now: 5_000, place: "kickoff のノート", coreDown: false })), [
    "会議の録音中 1:05 | kickoff のノート | -",
    "会議の録音を止める | - | stop",
  ]);
  const asked = { ...recording, question: { id: "q1", kind: "meeting_ended", asked_ms: 0, stop_ms: 300_000 } };
  assert.deepEqual(view(recordingMenuItems({ session: asked, now: 0, place: null, coreDown: false })), [
    "会議の録音中 1:00 | - | -",
    "会議が終わったようです。止めますか？ | - | -",
    "会議の録音を続ける | - | continue",
    "会議の録音を止める | - | stop",
  ]);
});

test("メニューバーの行: コアが止まっていれば文字起こしが止まっていることも出し、まとめている間はそれだけを出す", () => {
  assert.deepEqual(view(recordingMenuItems({ session: recording, now: 0, place: null, coreDown: true })), [
    "会議の録音中 1:00 | - | -",
    "文字起こしが止まっています（会議の録音は続いています） | - | -",
    "会議の録音を止める | - | stop",
  ]);
  assert.deepEqual(view(recordingMenuItems({ session: { ...recording, phase: "finishing" }, now: 0, place: null, coreDown: true })), ["会議の録音を保存しています… | - | -"]);
});
