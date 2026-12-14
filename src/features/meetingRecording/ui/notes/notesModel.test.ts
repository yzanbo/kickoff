import assert from "node:assert/strict";
import { test } from "vitest";
import type { MeetingRecordingSummary } from "@shared/meetingRecording/types";
import { bannerOf, lockOf, playBlockOf } from "./bannerModel";
import { initialSourceKey, sourceLabel, sourceOptions } from "./sourceModel";
import { nextAudioOf, placeOfSection, samePlace, withNoteRecording, withRecording } from "../statusModel";

const recording = (patch: Partial<MeetingRecordingSummary> = {}): MeetingRecordingSummary => ({
  id: 1,
  place: { kind: "notes", project_id: 3 },
  note_path: "録音/2026-12-13 10-00.md",
  state: "recording",
  source: { kind: "all" },
  audio_files: [{ name: "2026-12-13 10-00.m4a", duration_ms: null }],
  speakers: null,
  stop_reason: null,
  error: null,
  question: null,
  notices: [],
  untranscribed: 0,
  started_at: "2026-12-13T01:00:00.000Z",
  ended_at: null,
  ...patch,
});

test("録る音の一覧: Mac の音すべて → 前回の動いていないアプリ → 動いているアプリ → なし。初めは前回の音", () => {
  const apps = [{ bundle_id: "com.google.Chrome", name: "Google Chrome" }];
  const last = { kind: "app" as const, bundle_id: "us.zoom.xos", name: "zoom.us" };
  const options = sourceOptions(apps, last);
  assert.deepEqual(
    options.map((o) => [o.key, o.label]),
    [
      ["all", "Mac の音すべて"],
      ["app:us.zoom.xos", "zoom.us の音（起動を待ちます）"],
      ["app:com.google.Chrome", "Google Chrome の音"],
      ["none", "なし（マイクだけ）"],
    ],
  );
  assert.equal(initialSourceKey(options, last), "app:us.zoom.xos");
  assert.equal(initialSourceKey(sourceOptions(apps, null), null), "all");
  // 前回のアプリが動いていれば、待つ行は足さない
  assert.equal(sourceOptions([...apps, { bundle_id: "us.zoom.xos", name: "zoom.us" }], last).filter((o) => o.waiting).length, 0);
});

test("上の行: 録音中は経過と止める・止めたあとは話者を付けるまで AI でまとめるを押せない・済んだら話者の名前。AI に見せないノートは AI でまとめるを出さない", () => {
  const now = Date.parse("2026-12-13T01:12:30.000Z");
  const rec = bannerOf(recording(), now, false, false);
  assert.equal(rec.text, "会議の録音中 0:12:30");
  assert.equal(rec.canStop, true);
  assert.deepEqual(rec.summarize, { blocked: "会議の録音を止めてから押せます" });
  assert.deepEqual(bannerOf(recording({ state: "diarizing" }), now, false, false).summarize, { blocked: "話者を付けています" });
  const done = bannerOf(recording({ state: "done", speakers: { labels: ["話者 1", "話者 2"], names: {}, samples: {}, counts: { mic: null, app: null } } }), now, false, false);
  assert.equal(done.text, "会議の録音・話者 2 人");
  assert.equal(done.canName, true);
  assert.deepEqual(done.summarize, { blocked: null });
  assert.equal(bannerOf(recording({ state: "done" }), now, true, false).summarize, "hidden");
  const failed = bannerOf(recording({ state: "no_speakers", error: "モデルを落とせません", stop_reason: "sleep" }), now, false, false);
  assert.equal(failed.text, "話者を付けられませんでした（モデルを落とせません）");
  assert.equal(failed.canRediarize, true);
  assert.equal(failed.stopped, "会議の録音はスリープで止まりました");
});

test("上の行の問いと知らせ: 録音中は問いの文と「続ける」・新しい知らせ 2 つ（Mac の音を録れていなければ許可を開く）。止まった理由があれば続きを録れ、起こせていない区切りがあれば起こし直せる", () => {
  const now = Date.parse("2026-12-13T01:12:30.000Z");
  const notices = [
    { id: "n1", kind: "mic_switched", detail: "AirPods" },
    { id: "n2", kind: "no_system_audio", detail: "no_callbacks" },
    { id: "n3", kind: "disk_low", detail: "25" },
  ];
  const rec = bannerOf(recording({ question: { id: "q1", kind: "idle" }, notices }), now, false, false);
  assert.equal(rec.question, "話し声がありません。会議の録音を続けますか？");
  assert.deepEqual(
    rec.notices.map((n) => [n.text, n.privacy]),
    [
      ["ディスクの空きが少なくなっています（残り 25 分ほど）", false],
      ["Mac の音を録れていません（許可を確かめてください）", true],
    ],
  );
  assert.equal(rec.canContinue, false);
  // 止まった理由があり、話者を付け終えていれば続きを録れる（ほかで録っている間・利用者が止めたときは出さない）
  const slept = recording({ state: "done", stop_reason: "sleep", untranscribed: 2 });
  assert.equal(bannerOf(slept, now, false, false).canContinue, true);
  assert.equal(bannerOf(slept, now, false, true).canContinue, false);
  assert.equal(bannerOf(recording({ state: "done" }), now, false, false).canContinue, false);
  assert.equal(bannerOf(recording({ state: "diarizing", stop_reason: "sleep" }), now, false, false).canContinue, false);
  assert.equal(bannerOf(slept, now, false, false).retry, 2);
  assert.equal(bannerOf(recording({ untranscribed: 2 }), now, false, false).retry, 0);
  assert.equal(bannerOf(recording({ state: "done", stop_reason: "incompatible" }), now, false, false).stopped, "Kickoff の作り直しで止まりました");
  // 残した状態を読めなかった録音は、理由だけを出す（続きは録れない）
  const failed = bannerOf(recording({ state: "failed", error: "この録音の続きを扱えませんでした（音声は残しました）", stop_reason: "error" }), now, false, false);
  assert.equal(failed.text, "この録音の続きを扱えませんでした（音声は残しました）");
  assert.equal(failed.canContinue, false);
});

test("書かせない間と鳴らせない間: 録音中と話者を付け終えるまでは見るだけ。音声はまとめ終えるまで鳴らせない", () => {
  assert.match(lockOf(recording()) ?? "", /見るだけ/);
  assert.match(lockOf(recording({ state: "diarizing" })) ?? "", /見るだけ/);
  assert.equal(lockOf(recording({ state: "done" })), null);
  assert.equal(lockOf(null), null);
  assert.equal(playBlockOf(recording()), "会議の録音を止めると再生できます");
  assert.equal(playBlockOf(recording({ state: "diarizing" })), null);
});

test("状態と置き場所: 録り始めた録音をいまの録音にし、止まったら外す。欄の置き場所は共通・AI に見せない・ふつうで分ける", () => {
  const status = { available: true, can_recount: true, ready: true, reason: null, current: null };
  const started = withRecording(status, recording());
  assert.equal(started.current?.id, 1);
  assert.equal(withRecording(started, recording({ state: "processing" })).current, null);
  assert.equal(withRecording(started, recording({ id: 2, state: "done" })).current?.id, 1);
  assert.deepEqual(placeOfSection(3, "notes", false), { kind: "notes", project_id: 3 });
  assert.deepEqual(placeOfSection(9, "notes", true), { kind: "common" });
  assert.deepEqual(placeOfSection(3, "ai_hidden", false), { kind: "hidden", project_id: 3 });
  assert.equal(samePlace({ kind: "common" }, { kind: "common" }), true);
  assert.equal(samePlace({ kind: "notes", project_id: 3 }, { kind: "hidden", project_id: 3 }), false);
});

test("録る音の呼び名: 英字で終わるアプリの名前だけ「の」の前に空白を入れる", () => {
  assert.equal(sourceLabel({ kind: "app", bundle_id: "us.zoom.xos", name: "zoom.us" }), "zoom.us の音");
  assert.equal(sourceLabel({ kind: "app", bundle_id: "com.apple.systempreferences", name: "システム設定" }), "システム設定の音");
  assert.equal(sourceLabel({ kind: "none" }), "なし（マイクだけ）");
});

test("続けて再生（A7・A36）: 1 本目を鳴らし終えたら続きの音声の頭へ。まだまとめていない続き・最後の音声・知らない音声のあとは続けない", () => {
  const first = recording({ id: 1, state: "done", audio_files: [{ name: "2026-12-13 10-00.m4a", duration_ms: 45_000 }] });
  const second = recording({ id: 2, state: "done", audio_files: [{ name: "2026-12-13 10-00-続き2.m4a", duration_ms: 30_000 }] });
  const data = { recording: second, earlier: [first] };
  assert.equal(nextAudioOf(data, "録音/2026-12-13 10-00.m4a"), "録音/2026-12-13 10-00-続き2.m4a");
  assert.equal(nextAudioOf(data, "録音/2026-12-13 10-00-続き2.m4a"), null);
  assert.equal(nextAudioOf(data, "録音/ほか.m4a"), null);
  const merging = { recording: recording({ id: 2, state: "processing", audio_files: [{ name: "2026-12-13 10-00-続き2.m4a", duration_ms: null }] }), earlier: [first] };
  assert.equal(nextAudioOf(merging, "録音/2026-12-13 10-00.m4a"), null);
  assert.equal(nextAudioOf(null, "録音/2026-12-13 10-00.m4a"), null);
  // 録音の様子の知らせは、前の録音にも当てる（知らない録音は当てない）
  const named = { ...first, error: "x" };
  assert.deepEqual(withNoteRecording(data, named)?.earlier, [named]);
  assert.equal(withNoteRecording(data, recording({ id: 9 })), data);
});
