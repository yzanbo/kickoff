import assert from "node:assert/strict";
import { test } from "vitest";
import type { UpdateState } from "@shared/updates/types";
import { filesHeldReason, nextUpdateState, type UpdateEvent } from "./updateModel";

const run = (state: UpdateState, ...events: UpdateEvent[]) => events.reduce(nextUpdateState, state);
const idle: UpdateState = { kind: "idle" };
const ready: UpdateState = { kind: "ready", version: "0.1.0-beta.2" };
/** 待っていた作業が終わり、書きかけを聞かずに見ている */
const quiet: UpdateState = { kind: "confirming", version: "0.1.0-beta.2", quiet: true };

test("自動の確かめ: 見つけたらダウンロードし、済んだら ready（更新の知らせは確かめている間も出さない）", () => {
  assert.deepEqual(run(idle, { type: "checkStarted", manual: false }), idle);
  const downloading = run(idle, { type: "found", version: "0.1.0-beta.2", manual: false, skipped: null });
  assert.deepEqual(downloading, { kind: "downloading", version: "0.1.0-beta.2", percent: 0 });
  assert.deepEqual(run(downloading, { type: "progress", percent: 42.5 }), { kind: "downloading", version: "0.1.0-beta.2", percent: 42.5 });
  assert.deepEqual(run(downloading, { type: "downloaded", version: "0.1.0-beta.2" }), ready);
  // ダウンロードの失敗は何も出さず、次の回にまた確かめる
  assert.deepEqual(run(downloading, { type: "downloadFailed" }), idle);
});

test("自動の確かめ: 通信の失敗は何も出さず、印も消さない。新しい版がなくなったら印を消す", () => {
  assert.deepEqual(run(ready, { type: "checkFailed", manual: false }), ready);
  assert.deepEqual(run(idle, { type: "checkFailed", manual: false }), idle);
  assert.deepEqual(run(ready, { type: "notFound", manual: false }), idle);
  // 同じ版がまた見つかっても、取り直さない
  assert.deepEqual(run(ready, { type: "found", version: "0.1.0-beta.2", manual: false, skipped: null }), ready);
  // もっと新しい版が出たら、そちらを取りに行く
  assert.equal(run(ready, { type: "found", version: "0.1.0-beta.3", manual: false, skipped: null }).kind, "downloading");
});

test("飛ばす: 効くのはその版だけ。自動の確かめでは印を付けず、手で確かめたら取りに行く", () => {
  assert.deepEqual(run(ready, { type: "skipped" }), idle);
  assert.deepEqual(run(idle, { type: "found", version: "0.1.0-beta.2", manual: false, skipped: "0.1.0-beta.2" }), idle);
  assert.equal(run(idle, { type: "found", version: "0.1.0-beta.3", manual: false, skipped: "0.1.0-beta.2" }).kind, "downloading");
  assert.equal(run(idle, { type: "checkStarted", manual: true }, { type: "found", version: "0.1.0-beta.2", manual: true, skipped: "0.1.0-beta.2" }).kind, "downloading");
});

test("手で確かめる: 確認中 → 最新の版です / 確かめられなかった（前に新しい版があれば、その知らせに戻す）", () => {
  const checking = run(idle, { type: "checkStarted", manual: true });
  assert.deepEqual(checking, { kind: "checking", previous: idle });
  assert.deepEqual(run(checking, { type: "notFound", manual: true }), { kind: "latest" });
  assert.deepEqual(run(checking, { type: "checkFailed", manual: true }), { kind: "unreachable" });
  const fromReady = run(ready, { type: "checkStarted", manual: true });
  assert.deepEqual(run(fromReady, { type: "checkFailed", manual: true }), ready);
  assert.deepEqual(run(fromReady, { type: "found", version: "0.1.0-beta.2", manual: true, skipped: null }), ready);
  // 確認中に重ねて押しても、前の様子は 1 つだけ持つ
  assert.deepEqual(run(checking, { type: "checkStarted", manual: true }), checking);
});

test("更新して開き直す: 作業中のチャットがあれば待ち、なくなったら書きかけを見る。取り消せば ready に戻る", () => {
  assert.deepEqual(run(ready, { type: "installRequested" }, { type: "leaveCleared", running: 0, recording: false }), { kind: "installing", version: "0.1.0-beta.2" });
  const waiting = run(ready, { type: "installRequested" }, { type: "leaveCleared", running: 2, recording: false });
  assert.deepEqual(waiting, { kind: "waiting", version: "0.1.0-beta.2", running: 2, recording: false });
  assert.deepEqual(run(waiting, { type: "runningChanged", running: 1 }), { kind: "waiting", version: "0.1.0-beta.2", running: 1, recording: false });
  assert.deepEqual(run(waiting, { type: "runningChanged", running: 0 }), quiet);
  assert.deepEqual(run(waiting, { type: "installCancelled" }), ready);
  // 待っていないときの作業中の数・会議の録音は関係ない
  assert.deepEqual(run(ready, { type: "runningChanged", running: 0 }), ready);
  assert.deepEqual(run(ready, { type: "recordingChanged", recording: false }), ready);
});

test("更新して開き直す: 会議の録音中も待ち、作業中のチャットと会議の録音の両方が終わってから書きかけを見る", () => {
  const recording = run(ready, { type: "installRequested" }, { type: "leaveCleared", running: 0, recording: true });
  assert.deepEqual(recording, { kind: "waiting", version: "0.1.0-beta.2", running: 0, recording: true });
  assert.deepEqual(run(recording, { type: "recordingChanged", recording: false }), quiet);
  const both = run(ready, { type: "installRequested" }, { type: "leaveCleared", running: 1, recording: true });
  const chatsDone = run(both, { type: "runningChanged", running: 0 });
  assert.deepEqual(chatsDone, { kind: "waiting", version: "0.1.0-beta.2", running: 0, recording: true });
  const recordingDone = run(both, { type: "recordingChanged", recording: false });
  assert.deepEqual(recordingDone, { kind: "waiting", version: "0.1.0-beta.2", running: 1, recording: false });
  assert.deepEqual(run(chatsDone, { type: "recordingChanged", recording: false }), quiet);
  // 待っている間に録り始めたら、また待つ
  assert.deepEqual(run(recordingDone, { type: "recordingChanged", recording: true }), both);
});

test("書きかけの確かめ: 押したときにやめたら ready に戻る。待ったあとに消える書きかけがあれば held で待ち、もう一度押すと聞く", () => {
  const asking = run(ready, { type: "installRequested" });
  assert.deepEqual(asking, { kind: "confirming", version: "0.1.0-beta.2", quiet: false });
  assert.deepEqual(run(asking, { type: "leaveRefused" }), ready);
  const held = run(quiet, { type: "leaveRefused" });
  assert.deepEqual(held, { kind: "held", version: "0.1.0-beta.2" });
  assert.deepEqual(run(held, { type: "installRequested" }), asking);
  assert.deepEqual(run(held, { type: "installCancelled" }), ready);
  // 見ている間に作業が始まっていれば、また待つ
  assert.equal(run(quiet, { type: "leaveCleared", running: 1, recording: false }).kind, "waiting");
  assert.equal(run(quiet, { type: "leaveCleared", running: 0, recording: false }).kind, "installing");
});

test("入れられなかった: 入れている途中の失敗だけを failed にし、同じ版は取り直さない", () => {
  const installing: UpdateState = { kind: "installing", version: "0.1.0-beta.2" };
  const failed = run(installing, { type: "installFailed" });
  assert.deepEqual(failed, { kind: "failed", version: "0.1.0-beta.2" });
  assert.deepEqual(run(ready, { type: "installFailed" }), ready);
  assert.deepEqual(run(failed, { type: "found", version: "0.1.0-beta.2", manual: false, skipped: null }), failed);
  assert.deepEqual(run(failed, { type: "skipped" }), idle);
});

test("更新のファイルを消せない間: 取っている途中・入れるのを待っている間（手で確かめ直している間も）", () => {
  assert.equal(filesHeldReason(idle), null);
  assert.equal(filesHeldReason({ kind: "checking", previous: idle }), null);
  assert.match(filesHeldReason({ kind: "downloading", version: "1", percent: 3 }) ?? "", /ダウンロード/);
  assert.match(filesHeldReason({ kind: "checking", previous: ready }) ?? "", /入れるのを待っている/);
  // 入れられなかったあとに残ったファイルは、消してやり直せる
  assert.equal(filesHeldReason({ kind: "failed", version: "1" }), null);
});
