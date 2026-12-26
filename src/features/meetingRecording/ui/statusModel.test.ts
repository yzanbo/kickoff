import assert from "node:assert/strict";
import { test } from "vitest";
import { makeRecordingSummary as recording } from "@shared/meetingRecording/testing";
import { placeKey } from "@shared/meetingRecording/places";
import { elapsedOf, lastSourceOf, nextAudioOf, noteOfPlace, placeOfSection, rowMarksAt, samePlace, withNoteRecording, withRecording } from "./statusModel";

test("状態と置き場所: 録り始めた録音をいまの録音にし、止まったら外す。欄の置き場所は共通・AI に見せない・ふつうで分ける", () => {
  const status = { available: true, can_recount: true, ready: true, reason: null, current: null, after_stop: [] };
  const started = withRecording(status, recording());
  assert.equal(started.current?.id, 1);
  assert.equal(withRecording(started, recording({ state: "processing" })).current, null);
  assert.equal(withRecording(started, recording({ id: 2, state: "done" })).current?.id, 1);
  // 止めたあとの続きの間は「続きの途中の録音」に入り、済んだら外れる。関係のない録音の知らせでは、同じものを返す（画面を描き直させない）
  const working = withRecording(started, recording({ state: "processing" }));
  assert.deepEqual(working.after_stop.map((r) => r.id), [1]);
  const both = withRecording(working, recording({ id: 2, state: "diarizing" }));
  assert.deepEqual(withRecording(both, recording({ state: "diarizing" })).after_stop.map((r) => [r.id, r.state]), [[1, "diarizing"], [2, "diarizing"]]);
  assert.deepEqual(withRecording(both, recording({ state: "done" })).after_stop.map((r) => r.id), [2]);
  assert.equal(withRecording(working, recording({ id: 5, state: "done" })), working);
  assert.deepEqual(placeOfSection(3, "notes", false), { kind: "notes", project_id: 3 });
  assert.deepEqual(placeOfSection(9, "notes", true), { kind: "common" });
  assert.deepEqual(placeOfSection(3, "ai_hidden", false), { kind: "hidden", project_id: 3 });
});

test("同じ置き場所か: 種類とプロジェクトが同じときだけ（共通のノートはプロジェクトを見ない・null はどれとも違う）", () => {
  assert.equal(samePlace({ kind: "common" }, { kind: "common" }), true);
  assert.equal(samePlace({ kind: "notes", project_id: 3 }, { kind: "notes", project_id: 3 }), true);
  assert.equal(samePlace({ kind: "notes", project_id: 3 }, { kind: "hidden", project_id: 3 }), false);
  assert.equal(samePlace({ kind: "notes", project_id: 3 }, { kind: "notes", project_id: 4 }), false);
  assert.equal(samePlace({ kind: "common" }, { kind: "notes", project_id: 3 }), false);
  assert.equal(samePlace(null, { kind: "common" }), false);
  assert.equal(samePlace(null, null), false);
});

test("録り始める所のノート: 共通のノートは共通のプロジェクト（使えなければ null）・AI に見せないノートはその置き場", () => {
  assert.deepEqual(noteOfPlace({ kind: "notes", project_id: 3 }, 9), { projectId: 3, area: "notes" });
  assert.deepEqual(noteOfPlace({ kind: "hidden", project_id: 3 }, 9), { projectId: 3, area: "ai_hidden" });
  assert.deepEqual(noteOfPlace({ kind: "common" }, 9), { projectId: 9, area: "notes" });
  assert.equal(noteOfPlace({ kind: "common" }, null), null);
});

test("前回の音と経過: 前回がなければ Mac の音すべて。経過は録り始めからで、時計が戻っても 0 より小さくしない", () => {
  const zoom = { kind: "app" as const, bundle_id: "us.zoom.xos", name: "zoom.us" };
  assert.deepEqual(lastSourceOf({ meeting_recording_last_source: zoom }), zoom);
  assert.deepEqual(lastSourceOf({ meeting_recording_last_source: null }), { kind: "all" });
  assert.deepEqual(lastSourceOf(undefined), { kind: "all" });
  assert.equal(elapsedOf(recording(), Date.parse("2026-12-13T01:12:30.000Z")), 750_000);
  assert.equal(elapsedOf(recording(), Date.parse("2026-12-13T00:59:00.000Z")), 0);
});

test("続けて再生: 1 本目を鳴らし終えたら続きの音声の頭へ。まだまとめていない続き・最後の音声・知らない音声のあとは続けない", () => {
  const first = recording({ id: 1, state: "done", audio_files: [{ name: "2026-12-13 10-00.m4a", duration_ms: 45_000 }] });
  const second = recording({ id: 2, state: "done", audio_files: [{ name: "2026-12-13 10-00-続き2.m4a", duration_ms: 30_000 }] });
  const data = { recording: second, earlier: [first] };
  assert.equal(nextAudioOf(data, "_recordings/2026-12-13 10-00.m4a"), "_recordings/2026-12-13 10-00-続き2.m4a");
  assert.equal(nextAudioOf(data, "_recordings/2026-12-13 10-00-続き2.m4a"), null);
  assert.equal(nextAudioOf(data, "_recordings/ほか.m4a"), null);
  const merging = { recording: recording({ id: 2, state: "processing", audio_files: [{ name: "2026-12-13 10-00-続き2.m4a", duration_ms: null }] }), earlier: [first] };
  assert.equal(nextAudioOf(merging, "_recordings/2026-12-13 10-00.m4a"), null);
  assert.equal(nextAudioOf(null, "_recordings/2026-12-13 10-00.m4a"), null);
  // 録音の様子の知らせは、前の録音にも当てる（知らない録音は当てない）
  const named = { ...first, error: "x" };
  assert.deepEqual(withNoteRecording(data, named)?.earlier, [named]);
  assert.equal(withNoteRecording(data, recording({ id: 9 })), data);
});

test("一覧の行の印: その置き場所の、録っているノートと続きの途中のノートだけ。文は続きの種類ごと", () => {
  const audio = [{ name: "a.m4a", duration_ms: 1000 }];
  const status = {
    available: true,
    can_recount: true,
    ready: true,
    reason: null,
    current: recording({ note_path: "a.md" }),
    after_stop: [
      recording({ id: 2, note_path: "b.md", state: "processing" }),
      recording({ id: 3, note_path: "c.md", state: "processing", audio_files: audio }),
      recording({ id: 4, note_path: "d.md", state: "diarizing", place: { kind: "common" } }),
    ],
  };
  const at = (place: Parameters<typeof placeKey>[0]) => rowMarksAt(placeKey(place), status).map((m) => [m.path, m.kind, m.label]);
  assert.deepEqual(at({ kind: "notes", project_id: 3 }), [
    ["a.md", "live", "会議の録音中"],
    ["b.md", "busy", "会議の録音を保存しています"],
    ["c.md", "busy", "文字を起こし直しています"],
  ]);
  assert.deepEqual(at({ kind: "common" }), [["d.md", "busy", "話者を分析中"]]);
  assert.deepEqual(at({ kind: "hidden", project_id: 3 }), []);
  assert.deepEqual(rowMarksAt("common", undefined), []);
});
