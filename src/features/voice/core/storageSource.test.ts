// 使用容量の画面から音声入力のモデルを消す: 文字起こしの間・ほかの機能が使っている間は、設定の「音声入力」の削除も断る
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import { deferred } from "@shared/foundation/testing/async";
import { setup } from "@/app/core/testing/testServer";
import { Conflict } from "@/foundation/core/errors";
import { VoiceService } from "./service";
import { voiceStorageSource } from "./storageSource";

async function open() {
  const { k, call } = setup({ features: ["voice", "settings"] });
  await call("PUT", "/api/settings", { voice_enabled: true, voice_provider: "local", voice_model: "base" });
  const modelsDir = path.join(k.paths.dataDir, "models");
  const file = path.join(modelsDir, "ggml-base.bin");
  fs.mkdirSync(modelsDir, { recursive: true });
  fs.writeFileSync(file, "x");
  const text = deferred<string>();
  const unused = () => Promise.reject(new Error("呼ばない"));
  const voice = new VoiceService({
    store: k,
    modelsDir,
    publish: () => {},
    speech: { check: async () => ({ helper: false, available: false, locale: null, installed: false }), transcribe: unused, transcribeTimed: unused },
    engines: { local: () => text.promise, localTimed: unused, openai: unused },
    findTools: async () => ({ whisper: "/fake/whisper-cli", ffmpeg: "/fake/ffmpeg" }),
  });
  const source = voiceStorageSource(modelsDir, voice);
  return {
    file,
    text,
    voice,
    blocked: async () => (await source.list!({ base: { bytes: 1, freeable: null, disk: null } })).items.map((i) => i.blocked),
    remove: () => source.remove!("base", "purge", { seen: null, options: [], onTrashed: () => {}, onPurging: () => {} }),
  };
}

test("文字起こしが終わるまでと、録音などで使っている間は消せない", async () => {
  const t = await open();
  const done = t.voice.transcribe({ bytes: new Uint8Array([1]), name: "a.webm", type: "audio/webm" });
  assert.deepEqual(await t.blocked(), ["文字起こしの途中なので消せません"]);
  assert.equal((await t.remove()).kind, "kept");
  await assert.rejects(t.voice.removeModel("base"), Conflict);
  t.text.resolve("文");
  assert.equal(await done, "文");
  let busy: string | null = "録音中";
  t.voice.addModelHold(() => busy);
  assert.deepEqual(await t.blocked(), ["録音中"]);
  assert.ok(fs.existsSync(t.file));
  busy = null;
  assert.deepEqual(await t.blocked(), [null]);
  assert.deepEqual(await t.remove(), { kind: "purged" });
  assert.equal(fs.existsSync(t.file), false);
});

test("落とし終えていないモデルは、使っている間でも設定の「音声入力」からやめられる", async () => {
  const t = await open();
  t.voice.addModelHold(() => "録音中");
  await t.voice.removeModel("small");
  assert.ok(fs.existsSync(t.file));
});
