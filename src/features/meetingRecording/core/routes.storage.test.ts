// 使用容量の画面から話者の分析のモデルとキャッシュを消す: 録音中・止めたあとの続きの間は、音声入力のモデルと一緒に断る
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import { errorOf, setup } from "@/app/core/testing/testServer";
import { measureStorage, removeFromStorage } from "@/features/storage/core/testing";

test("録音中は消せず、録音がなければ消せる", async () => {
  const t = setup({ features: ["meetingRecording", "settings"] });
  const model = path.join(t.k.paths.dataDir, "models", "diarizer", "a.bin");
  fs.mkdirSync(path.dirname(model), { recursive: true });
  fs.writeFileSync(model, Buffer.alloc(100_000, 1));
  const whisper = path.join(t.k.paths.dataDir, "models", "ggml-base.bin");
  fs.writeFileSync(whisper, "x");
  await measureStorage(t, "voiceModels");
  await t.call("PUT", "/api/settings", { meeting_recording_method: "macos" });
  const started = await t.api("POST /api/meeting-recording/start", { body: { place: { kind: "notes", project_id: t.project.id }, source: { kind: "all" } } });
  assert.equal(started.status, 201);
  assert.match((await removeFromStorage(t, "meetingRecording.models", "purge", ["models"]))!.details[0]!.reason, /会議の録音中/);
  const refused = await t.api("DELETE /api/voice/models/:modelId", { params: { modelId: "base" } });
  assert.deepEqual([refused.status, errorOf(refused)], [409, "会議の録音中か、話者の分析の途中なので消せません"]);
  assert.ok(fs.existsSync(model) && fs.existsSync(whisper));
  t.k.db.prepare("UPDATE meeting_recordings SET state = 'done'").run();
  assert.equal(await removeFromStorage(t, "meetingRecording.models", "purge", ["models"]), null);
  assert.equal(fs.existsSync(model), false);
});
