import assert from "node:assert/strict";
import { test } from "vitest";
import { makeRecordingSummary as recording } from "@shared/meetingRecording/testing";
import { bannerOf, lockOf, playBlockOf } from "./bannerModel";

test("上の行: 録音中は経過と止める・止めたあとは話者を付けている間も AI でまとめるを押せる（送った指示はコアが待たせる）・済んだら話者の名前。AI に見せないノートは AI でまとめるを出さない", () => {
  const now = Date.parse("2026-12-13T01:12:30.000Z");
  const rec = bannerOf(recording(), now, false, null);
  assert.equal(rec.text, "会議の録音中 0:12:30");
  assert.equal(rec.canStop, true);
  assert.deepEqual(rec.summarize, { blocked: "会議の録音を止めてから押せます" });
  assert.deepEqual(bannerOf(recording({ state: "diarizing" }), now, false, null).summarize, { blocked: null });
  const done = bannerOf(recording({ state: "done", speakers: { labels: ["話者 1", "話者 2"], names: {}, samples: {}, counts: { mic: null, app: null } } }), now, false, null);
  assert.equal(done.text, "会議の録音・話者 2 人");
  assert.equal(done.canName, true);
  assert.deepEqual(done.summarize, { blocked: null });
  assert.equal(bannerOf(recording({ state: "done" }), now, true, null).summarize, "hidden");
  const failed = bannerOf(recording({ state: "no_speakers", error: "モデルを落とせません", stop_reason: "sleep" }), now, false, null);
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
  const rec = bannerOf(recording({ question: { id: "q1", kind: "idle" }, notices }), now, false, null);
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
  assert.equal(bannerOf(slept, now, false, null).canContinue, true);
  assert.equal(bannerOf(slept, now, false, recording({ id: 2 })).canContinue, false);
  assert.equal(bannerOf(recording({ state: "done" }), now, false, null).canContinue, false);
  assert.equal(bannerOf(recording({ state: "diarizing", stop_reason: "sleep" }), now, false, null).canContinue, false);
  assert.equal(bannerOf(slept, now, false, null).retry, 2);
  assert.equal(bannerOf(recording({ untranscribed: 2 }), now, false, null).retry, 0);
  assert.equal(bannerOf(recording({ state: "done", stop_reason: "incompatible" }), now, false, null).stopped, "Kickoff の作り直しで止まりました");
  // 残した状態を読めなかった録音は、理由だけを出す（続きは録れない）
  const failed = bannerOf(recording({ state: "failed", error: "この録音の続きを扱えませんでした（音声は残しました）", stop_reason: "error" }), now, false, null);
  assert.equal(failed.text, "この録音の続きを扱えませんでした（音声は残しました）");
  assert.equal(failed.canContinue, false);
});

test("上の行のライセンス: 話者を付けている間だけ出す（初めてならモデルを落とす前の案内）", () => {
  const now = Date.parse("2026-12-13T01:12:30.000Z");
  assert.equal(bannerOf(recording({ state: "diarizing" }), now, false, null).licenses, true);
  assert.equal(bannerOf(recording(), now, false, null).licenses, false);
  assert.equal(bannerOf(recording({ state: "done" }), now, false, null).licenses, false);
});

test("書かせない間と鳴らせない間: 録音中と話者を付け終えるまでは見るだけ。音声はまとめ終えるまで鳴らせない", () => {
  assert.match(lockOf(recording()) ?? "", /見るだけ/);
  assert.match(lockOf(recording({ state: "diarizing" })) ?? "", /見るだけ/);
  assert.equal(lockOf(recording({ state: "done" })), null);
  assert.equal(lockOf(null), null);
  assert.equal(lockOf(undefined), null);
  assert.equal(playBlockOf(recording()), "会議の録音を止めると再生できます");
  assert.equal(playBlockOf(recording({ state: "diarizing" })), null);
});
