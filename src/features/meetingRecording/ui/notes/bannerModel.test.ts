import assert from "node:assert/strict";
import { test } from "vitest";
import { INCOMPATIBLE_STOP_REASON } from "@shared/meetingRecording/alerts";
import { RECORDER_STOP_REASONS } from "@shared/meetingRecording/recorderProtocol";
import { makeRecordingSummary as recording } from "@shared/meetingRecording/testing";
import { MEETING_RECORDING_STATES, type MeetingRecordingSummary } from "@shared/meetingRecording/types";
import { bannerOf, lockOf, playBlockOf, type BannerActionKind, type BannerInput, type BannerModel } from "./bannerModel";

const NOW = Date.parse("2026-12-13T01:12:30.000Z");
const banner = (patch: Partial<MeetingRecordingSummary> = {}, input: Partial<BannerInput> = {}) => bannerOf(recording(patch), { now: NOW, canAsk: true, current: null, ...input });
const kinds = (actions: { kind: BannerActionKind }[]) => actions.map((a) => a.kind);
const strong = (row: { actions: { kind: BannerActionKind; strong: boolean }[] }) => kinds(row.actions.filter((a) => a.strong));
/** どの行のどのボタンか（main と、黄色の行の id） */
const placed = (b: BannerModel, kind: BannerActionKind) => [...(kinds(b.main.actions).includes(kind) ? ["main"] : []), ...b.alerts.filter((a) => kinds(a.actions).includes(kind)).map((a) => a.id)];

const audio = [{ name: "2026-12-13 10-00.m4a", duration_ms: 1_925_000 }];
const speakers = { labels: ["話者 1", "話者 2"], names: {}, samples: {}, counts: { mic: null, app: null } };

test("録音中: 経過と「止める」だけ。まとめる・閉じるは出さない", () => {
  const { main, alerts } = banner();
  assert.deepEqual([main.kind, main.kind === "recording" && main.clock, kinds(main.actions), alerts], ["recording", "0:12:30", ["stop"], []]);
});

test("止めたあと: 保存中は経過なし、分析中は始めてからの経過と初めてのダウンロードの案内。どちらも先に頼める", () => {
  const saving = banner({ state: "processing" }).main;
  assert.ok(saving.kind === "analyzing");
  assert.deepEqual([saving.stage, saving.clock, saving.licenses, kinds(saving.actions)], ["saving", null, false, ["summarize"]]);
  const analyzing = banner({ state: "diarizing", audio_files: audio, diarizing_since: "2026-12-13T01:10:00.000Z" }).main;
  assert.ok(analyzing.kind === "analyzing");
  assert.deepEqual([analyzing.stage, analyzing.clock, analyzing.last, analyzing.licenses], ["analyzing", "0:02:30", "完了", true]);
  assert.equal(analyzing.sub, "「AI でまとめる」は先に頼めます。分析が終わると始まります");
  // 起動し直した直後は、まだ分析を始めていない
  const waiting = banner({ state: "diarizing", audio_files: audio }).main;
  assert.equal(waiting.kind === "analyzing" && waiting.clock, null);
});

test("預かっている件数: 自動で始まるとき・止めているとき・ほかの待ちで文を分け、頼めないノートでは案内を出さない", () => {
  const of = (queue: BannerInput["queue"], canAsk = true) => {
    const { main } = banner({ state: "diarizing", audio_files: audio }, { queue, canAsk });
    assert.ok(main.kind === "analyzing");
    return [main.last, main.sub];
  };
  assert.deepEqual(of({ count: 2, start: "auto" }), ["AI に送る", "依頼を 2 件預かっています。分析が終わると自動で始まります"]);
  assert.deepEqual(of({ count: 1, start: "stopped" }), ["完了", "依頼を 1 件預かっています。送信待ちを止めています"]);
  assert.deepEqual(of({ count: 1, start: "other" }), ["完了", "依頼を 1 件預かっています"]);
  assert.deepEqual(of({ count: 0, start: "auto" }), ["完了", "「AI でまとめる」は先に頼めます。分析が終わると始まります"]);
  assert.deepEqual(of(undefined, false), ["完了", null]);
});

test("起こし直し: 音声を置いたあとの processing は「起こし直しています」で、段階も経過も出さない", () => {
  const { main } = banner({ state: "processing", audio_files: audio, result_seen: true }, { queue: { count: 1, start: "auto" } });
  assert.deepEqual([main.kind, main.kind === "retranscribing" && main.sub], ["retranscribing", "依頼を 1 件預かっています。起こし直しが終わると自動で始まります"]);
});

test("分析が終わった: 見終えるまでは緑で「話者の名前」を目立たせ、見終えたら小さな表示。話者がいなければ緑にしない", () => {
  const ready = banner({ state: "done", audio_files: audio, speakers }).main;
  assert.deepEqual([ready.kind, ready.kind === "ready" && ready.title, kinds(ready.actions), strong(ready)], ["ready", "話者 2 人に分けました", ["name", "summarize", "dismiss"], ["name"]]);
  const seen = banner({ state: "done", audio_files: audio, speakers, result_seen: true, untranscribed: 2 }).main;
  assert.deepEqual([seen.kind, seen.kind === "settled" && seen.title, kinds(seen.actions), strong(seen)], ["settled", "会議の録音・話者 2 人", ["name", "retranscribe", "summarize"], []]);
  assert.equal(banner({ state: "done", audio_files: audio, speakers: { ...speakers, labels: [] } }).main.kind, "settled");
});

test("分けられなかった: 音声が残っていれば分け直しを目立たせ、置けなかったなら理由だけを出して分け直しは出さない", () => {
  const kept = banner({ state: "no_speakers", audio_files: audio, error: "モデルを落とせません" }).main;
  assert.ok(kept.kind === "no_speakers");
  assert.deepEqual([kept.sub, kept.reason, kinds(kept.actions), strong(kept)], ["文字起こしと音声は残っています。まとめも作れます", "モデルを落とせません", ["rediarize", "summarize", "dismiss"], ["rediarize"]]);
  const lost = banner({ state: "no_speakers", error: "音声を置けませんでした: 空きがありません" }).main;
  assert.ok(lost.kind === "no_speakers");
  assert.deepEqual([lost.sub, lost.reason, kinds(lost.actions)], ["音声を置けませんでした: 空きがありません", null, ["summarize", "dismiss"]]);
  assert.deepEqual(placed(banner({ state: "no_speakers", untranscribed: 1 }), "retranscribe"), [], "音声がなければ起こし直せない");
  const failed = banner({ state: "failed", error: "この録音の続きを扱えませんでした（音声は残しました）", stop_reason: "error" });
  assert.deepEqual([failed.main.kind, failed.main.kind === "failed" && failed.main.title, failed.alerts], ["failed", "この録音の続きを扱えませんでした（音声は残しました）", []]);
});

test("分け直せなかった: 前に分けた話者がいれば、残っていることを書いて「話者の名前」も出す。見終えたあとも人数を出す", () => {
  const { main } = banner({ state: "no_speakers", audio_files: audio, speakers, error: "モデルを落とせません" });
  assert.ok(main.kind === "no_speakers");
  assert.deepEqual([main.title, main.sub, kinds(main.actions), strong(main)], ["話者を分け直せませんでした", "前に分けた話者と名前は残っています。まとめも作れます", ["name", "rediarize", "summarize", "dismiss"], ["rediarize"]]);
  const seen = banner({ state: "no_speakers", audio_files: audio, speakers, result_seen: true }).main;
  assert.deepEqual([seen.kind === "settled" && seen.title, kinds(seen.actions)], ["会議の録音・話者 2 人", ["name", "rediarize", "summarize"]]);
});

test("録音中の黄色の行: 問い・Mac の音・ディスクはいつも出し、マイクの切り替えは小さな文で新しい 2 つだけ", () => {
  const mic = (id: string, detail: string) => ({ id, kind: "mic_switched", detail });
  const { main, alerts } = banner({
    question: { id: "q1", kind: "idle" },
    notices: [{ id: "a", kind: "no_system_audio", detail: null }, { id: "b", kind: "disk_low", detail: "25" }, mic("m1", "A"), mic("m2", "B"), mic("m3", "C")],
  });
  assert.deepEqual(
    alerts.map((a) => [a.id, a.title, kinds(a.actions)]),
    [
      ["q1", "話し声がありません。会議の録音を続けますか？", ["keep", "stop"]],
      ["a", "Mac の音を録れていません", ["privacy"]],
      ["b", "ディスクの空きが少なくなっています（残り 25 分ほど）", []],
    ],
  );
  assert.ok(main.kind === "recording");
  assert.deepEqual(main.lines.map((l) => l.id), ["m3", "m2"]);
});

test("Mac の音の知らせが 2 つあれば、あきらめたほうだけを出す", () => {
  const { alerts } = banner({
    notices: [
      { id: "gave-up", kind: "no_system_audio", detail: "no_callbacks" },
      { id: "silent", kind: "no_system_audio", detail: null },
    ],
  });
  assert.deepEqual(alerts.map((a) => [a.id, a.sub]), [["gave-up", "いまはマイクの声だけを録っています。相手の声は残りません"]]);
});

test("途中で止まった: 止まった時刻と理由を黄色の行に出し、続きの間は青い行と並べる。答えがなくて止まったときは小さな文だけ", () => {
  const working = banner({ state: "diarizing", audio_files: audio, stop_reason: "sleep" });
  assert.deepEqual([working.main.kind, working.alerts.map((a) => [a.title, a.sub, kinds(a.actions)])], ["analyzing", [["録音は 0:32:05 で止まりました", "Mac がスリープしたためです。ここまでの音声と文字は残っています", []]]]);
  assert.equal(banner({ state: "processing", stop_reason: "disk" }).alerts[0]?.title, "録音は途中で止まりました");
  const unanswered = banner({ state: "done", audio_files: audio, stop_reason: "unanswered" });
  assert.deepEqual([unanswered.alerts, unanswered.main.kind === "settled" && unanswered.main.stopped], [[], "止め忘れの問いに答えがなかったので止まりました"]);
  assert.deepEqual(kinds(unanswered.main.actions), ["resume", "summarize"]);
});

test("続きを録る: ほかで録っている間・音声を置けていないとき・利用者が止めたときは出さない", () => {
  const slept = { state: "done", audio_files: audio, stop_reason: "sleep" } as const;
  assert.deepEqual(placed(banner(slept), "resume"), ["stopped"]);
  assert.deepEqual(placed(banner(slept, { current: recording({ id: 2 }) }), "resume"), []);
  assert.deepEqual(placed(banner({ state: "done", stop_reason: "sleep" }), "resume"), []);
  assert.deepEqual(placed(banner({ state: "done", audio_files: audio }), "resume"), []);
});

test("どの状態・見終えたか・止まった理由でも、まとめる・閉じる・続きを録るは 2 つ出ず、頼めないノートではまとめるを出さない", () => {
  for (const state of MEETING_RECORDING_STATES)
    for (const result_seen of [false, true])
      for (const stop_reason of [null, ...RECORDER_STOP_REASONS.filter((x) => x !== "user"), INCOMPATIBLE_STOP_REASON, "unknown"])
        for (const audio_files of [audio, recording().audio_files])
          for (const labels of [[], speakers.labels]) {
            const patch = { state, result_seen, stop_reason, audio_files, speakers: { ...speakers, labels } };
            const b = banner(patch);
            const where = JSON.stringify(patch);
            const big = b.main.kind === "ready" || b.main.kind === "no_speakers";
            const stopped = b.alerts.some((a) => a.id === "stopped");
            assert.deepEqual(placed(b, "summarize"), state === "recording" ? [] : [b.main.kind === "settled" && stopped ? "stopped" : "main"], where);
            assert.deepEqual(placed(b, "dismiss"), big ? ["main"] : b.main.kind === "settled" && stopped ? ["stopped"] : [], where);
            assert.ok(placed(b, "resume").length <= 1, where);
            for (const row of [b.main, ...b.alerts]) assert.ok(strong(row).length <= 1, where);
            // 見終えたあとは、続けられなかった録音のほかは大きな行を出さない
            if (result_seen && (state === "done" || state === "no_speakers")) assert.deepEqual([b.main.kind, b.alerts], ["settled", []], where);
            assert.deepEqual(placed(banner(patch, { canAsk: false }), "summarize"), [], where);
          }
});

test("書かせない間と鳴らせない間: 録音中と続きが済むまでは見るだけ。音声はまとめ終えるまで鳴らせない", () => {
  assert.match(lockOf(recording()) ?? "", /録音中は見るだけ/);
  assert.match(lockOf(recording({ state: "diarizing" })) ?? "", /話者の分析が終わるまで見るだけ/);
  assert.match(lockOf(recording({ state: "processing", audio_files: audio })) ?? "", /起こし直しが終わるまで見るだけ/);
  assert.equal(lockOf(recording({ state: "done" })), null);
  assert.equal(lockOf(null), null);
  assert.equal(lockOf(undefined), null);
  assert.equal(playBlockOf(recording()), "会議の録音を止めると再生できます");
  assert.equal(playBlockOf(recording({ state: "diarizing" })), null);
});
