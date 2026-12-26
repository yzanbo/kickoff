// 使用容量の登録がそろっているか（組み立てた全部の機能で。1 つずつの中身は、持ち主の機能の storageSource.test.ts）
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import { STORAGE_KIND_IDS, type StorageKind } from "@shared/storage/types";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { setup, until } from "./testing/testServer";

test("どの種類にも、1 つ以上の登録がある。測れない種類がなく、キャッシュとモデルは中身のあるものだけ行に出る", async () => {
  const dataDir = tempDir({ real: true });
  for (const file of ["Cache/a", "Partitions/kickoff-browser/Cache/a", "Partitions/kickoff-browser/Cookies", "image-cache/a", "models/ggml-base.bin", "models/diarizer/a", "logs/a"]) {
    fs.mkdirSync(path.dirname(path.join(dataDir, file)), { recursive: true });
    fs.writeFileSync(path.join(dataDir, file), Buffer.alloc(10_000, 1));
  }
  const { api } = setup({ dataDir, dbFile: path.join(dataDir, "kickoff.db") });
  await api("POST /api/storage/open");
  const overview = async () => (await api("GET /api/storage")).body;
  await until(async () => (await overview()).kinds.every((k) => !k.measuring), 20_000);
  const { kinds } = await overview();
  assert.deepEqual(kinds.filter((k) => k.failed), []);
  // アプリ本体は、配ったアプリだけが登録する。残りは、中身があるときだけ行を出す種類
  const absent: StorageKind[] = ["updateBackup", "replaced", "folderMove", "app"];
  assert.deepEqual(kinds.map((k) => k.kind), STORAGE_KIND_IDS.filter((id) => !absent.includes(id)));
  const labels = async (kind: StorageKind) => (await api("GET /api/storage/kinds/:kind", { params: { kind } })).body.items.map((i) => i.label).toSorted();
  assert.deepEqual(await labels("caches"), ["ブラウザのキャッシュ", "取ってきた画像", "画面のキャッシュ"]);
  assert.deepEqual(await labels("voiceModels"), ["会議の録音: 話者の分析", "音声入力: base"]);
});
