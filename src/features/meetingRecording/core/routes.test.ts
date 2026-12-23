// API のテスト: 会議の録音（いまは録り始められるかの確かめ。共通の準備は testing/testServer.ts）
import assert from "node:assert/strict";
import { test } from "vitest";
import { setup } from "@/app/core/testing/testServer";

test("状態: 音声入力のオン・オフと関係なく、会議の録音の方法・モデルで録り始められるかを返す（この Mac の Whisper はツールとモデル）", async () => {
  const { call, api, voiceFake } = setup({ features: ["meetingRecording", "settings"] });
  // 音声入力はオフのまま（既定）。会議の録音の既定の方法は この Mac の Whisper
  voiceFake.tools = { whisper: null, ffmpeg: "/fake/ffmpeg" };
  const missing = (await api("GET /api/meeting-recording")).body;
  assert.equal(missing.ready, false);
  assert.match(missing.reason ?? "", /whisper-cli が見つかりません/);

  voiceFake.tools = { whisper: "/fake/whisper-cli", ffmpeg: "/fake/ffmpeg" };
  await call("PUT", "/api/settings", { meeting_recording_model: "base" });
  const noModel = (await api("GET /api/meeting-recording")).body;
  assert.match(noModel.reason ?? "", /モデル（base）をダウンロード/);
});

test("状態: macOS の音声認識は、会議の録音の言語で確かめる（言語に対応していなければ理由を返す）", async () => {
  const { call, api, voiceFake } = setup({ features: ["meetingRecording", "settings"] });
  await call("PUT", "/api/settings", { meeting_recording_method: "macos", meeting_recording_language: "en" });
  const ok = (await api("GET /api/meeting-recording")).body;
  assert.deepEqual(ok, { available: true, can_recount: true, ready: true, reason: null, current: null, after_stop: [] });
  voiceFake.speech = { helper: true, available: true, locale: null, installed: false };
  const unsupported = (await api("GET /api/meeting-recording")).body;
  assert.equal(unsupported.ready, false);
  assert.match(unsupported.reason ?? "", /選んだ言語に対応していません/);
});

test("設定: 方法に OpenAI・言語に自動は選べない。置き場所と録る音は形を確かめて覚える", async () => {
  const { call } = setup({ features: ["meetingRecording", "settings"] });
  assert.equal((await call("PUT", "/api/settings", { meeting_recording_method: "openai" })).status, 400);
  assert.equal((await call("PUT", "/api/settings", { meeting_recording_language: "auto" })).status, 400);
  assert.equal((await call("PUT", "/api/settings", { meeting_recording_last_place: { kind: "notes" } })).status, 400);
  const saved = await call("PUT", "/api/settings", {
    meeting_recording_last_place: { kind: "hidden", project_id: 3 },
    meeting_recording_last_source: { kind: "app", bundle_id: "us.zoom.xos", name: "zoom.us" },
  });
  assert.equal(saved.status, 200);
  const settings = (await call("GET", "/api/settings")).body;
  assert.deepEqual(settings.meeting_recording_last_place, { kind: "hidden", project_id: 3 });
  assert.deepEqual(settings.meeting_recording_last_source, { kind: "app", bundle_id: "us.zoom.xos", name: "zoom.us" });
  assert.equal(settings.meeting_recording_hotkey, null);
});

test("接続の状態: 会議の録音中かを返す（まだ録らないので false。会議の録音を組み立てていなくても false）", async () => {
  const withFeature = setup({ features: ["meetingRecording", "settings"] });
  assert.equal((await withFeature.call("GET", "/api/status")).body.meeting_recording, false);
  const without = setup({ features: ["settings"] });
  assert.equal((await without.call("GET", "/api/status")).body.meeting_recording, false);
});

test("状態: macOS 14.2 より古い Mac では使えず、人数を入れて分け直すのは macOS 15 以上だけ", async () => {
  const first = setup({ features: ["meetingRecording", "settings"] });
  first.meetingRecordingFake.darwinRelease = "23.1.0";
  first.meetingRecordingFake.apps = [{ bundle_id: "us.zoom.xos", name: "zoom.us" }];
  const old = setup({ features: ["meetingRecording", "settings"], fakes: first });
  const body = (await old.api("GET /api/meeting-recording")).body;
  assert.equal(body.available, false);
  assert.equal(body.can_recount, false);
  assert.deepEqual((await old.api("GET /api/meeting-recording/apps")).body, { apps: [] });
});

test("アプリの一覧とノートの録音: 録る音に選べるアプリを返し、録音のノートでなければ recording は null", async () => {
  const first = setup({ features: ["meetingRecording", "settings"] });
  first.meetingRecordingFake.apps = [{ bundle_id: "us.zoom.xos", name: "zoom.us" }];
  const s = setup({ features: ["meetingRecording", "settings"], fakes: first });
  assert.deepEqual((await s.api("GET /api/meeting-recording/apps")).body, { apps: [{ bundle_id: "us.zoom.xos", name: "zoom.us" }] });
  const none = await s.api("GET /api/meeting-recording/of-note", { query: { project_id: s.project.id, area: "notes", path: "a.md" } });
  assert.deepEqual(none.body, { recording: null, earlier: [] });
});
