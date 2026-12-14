import assert from "node:assert/strict";
import { test } from "vitest";
import type { MenubarHelperMenuItem } from "@shared/notifications/menubarHelper";
import { recordingMenuItems, startKeyOf } from "./menuModel";
import type { RecorderSession } from "./recorderModel";

const recording: RecorderSession = { id: "r1", pid: 1, phase: "recording", elapsedMs: 60_000, elapsedAt: 0, question: null, notices: [] };
/** 行を「文 | 右の文 | 選んだときの ID」で見る */
const view = (items: MenubarHelperMenuItem[]) => items.map((i) => (i.kind === "item" ? `${i.title} | ${i.detail ?? "-"} | ${i.id ?? "-"}` : i.kind));

const places = [
  { key: "notes:1", label: "kickoff のノート", place: { kind: "notes", project_id: 1 } },
  { key: "common", label: "共通のノート", place: { kind: "common" } },
] as const;
const idle = { session: null, now: 0, place: null, coreDown: false, spawning: false, places: [...places] };

test("メニューバーの行: 録っていなければ「会議の録音を始める」の下にコアが並べた置き場所を出し、選んだ行から key を引ける", () => {
  const items = recordingMenuItems(idle);
  assert.deepEqual(view(items), ["会議の録音を始める | - | -"]);
  const top = items[0]!;
  assert.ok(top.kind === "item" && top.submenu);
  assert.deepEqual(view(top.submenu), ["kickoff のノート | - | start:notes:1", "共通のノート | - | start:common"]);
  assert.equal(startKeyOf("start:notes:1"), "notes:1");
  assert.equal(startKeyOf("stop"), null);
});

test("メニューバーの行: 置き場所がない・コアが止まっていれば始める行は出さず、起こしている間はそのことだけを出す", () => {
  assert.deepEqual(recordingMenuItems({ ...idle, places: [] }), []);
  assert.deepEqual(recordingMenuItems({ ...idle, coreDown: true }), []);
  assert.deepEqual(view(recordingMenuItems({ ...idle, spawning: true })), ["会議の録音を始めています… | - | -"]);
});

test("メニューバーの行: 録っている間は経過と置き場所と「止める」、問いがあれば「続ける」も出す", () => {
  assert.deepEqual(view(recordingMenuItems({ session: recording, now: 5_000, place: "kickoff のノート", coreDown: false, spawning: false, places: [] })), [
    "会議の録音中 1:05 | kickoff のノート | -",
    "会議の録音を止める | - | stop",
  ]);
  const asked = { ...recording, question: { id: "q1", kind: "meeting_ended", asked_ms: 0, stop_ms: 300_000 } };
  assert.deepEqual(view(recordingMenuItems({ session: asked, now: 0, place: null, coreDown: false, spawning: false, places: [] })), [
    "会議の録音中 1:00 | - | -",
    "会議が終わったようです。止めますか？ | - | -",
    "会議の録音を続ける | - | continue",
    "会議の録音を止める | - | stop",
  ]);
});

test("メニューバーの行: 新しい知らせ 2 つを出し、Mac の音を録れていなければ許可を開く行を足す", () => {
  const notices = [
    { id: "n1", kind: "mic_switched", at_ms: 0, detail: "AirPods" },
    { id: "n2", kind: "no_system_audio", at_ms: 0, detail: "no_callbacks" },
    { id: "n3", kind: "disk_low", at_ms: 0, detail: "25" },
  ];
  assert.deepEqual(view(recordingMenuItems({ session: { ...recording, notices }, now: 0, place: null, coreDown: false, spawning: false, places: [] })), [
    "会議の録音中 1:00 | - | -",
    "ディスクの空きが少なくなっています（残り 25 分ほど） | - | -",
    "Mac の音を録れていません（許可を確かめてください） | - | -",
    "Mac の音の許可を開く | - | privacy",
    "会議の録音を止める | - | stop",
  ]);
});

test("メニューバーの行: コアが止まっていれば文字起こしが止まっていることも出し、まとめている間はそれだけを出す", () => {
  assert.deepEqual(view(recordingMenuItems({ session: recording, now: 0, place: null, coreDown: true, spawning: false, places: [] })), [
    "会議の録音中 1:00 | - | -",
    "文字起こしが止まっています（会議の録音は続いています） | - | -",
    "会議の録音を止める | - | stop",
  ]);
  assert.deepEqual(view(recordingMenuItems({ session: { ...recording, phase: "finishing" }, now: 0, place: null, coreDown: true, spawning: false, places: [] })), ["会議の録音を保存しています… | - | -"]);
});
