// 使用容量の画面から消すところを試すテストの補助（種類ごとに登録する機能が使う）
import assert from "node:assert/strict";
import type { StorageCheck, StorageKind, StorageNotice, StorageRemoveHow } from "@shared/storage/types";
import { until, type setup } from "@/app/core/testing/testServer";

/** 前の起動で途中になったことにするため */
export { createStorageStore, type JobTarget } from "./store";

type Server = Pick<ReturnType<typeof setup>, "api">;

/** その種類を測り終えるまで待つ（名前の決まった行は、中身があると分かってから一覧に出る） */
export async function measureStorage({ api }: Server, kind: StorageKind): Promise<void> {
  await api("POST /api/storage/measure", { body: { kinds: [kind] } });
  await until(async () => (await api("GET /api/storage")).body.kinds.every((k) => k.kind !== kind || !k.measuring), 10_000);
}

/** 選んだものを消すと失うもの */
export const checkStorage = async ({ api }: Server, source: string, ids: readonly (string | number)[]): Promise<StorageCheck> =>
  (await api("POST /api/storage/check", { body: { targets: ids.map((id) => ({ source, id: String(id) })) } })).body;

/** 確かめてから消し、終わるまで待つ。残ったものなどの知らせを返す（なければ null）。between は、確かめてから消すまでの間にすること */
export async function removeFromStorage(t: Server, source: string, how: StorageRemoveHow, ids: readonly (string | number)[], { between = () => {}, options = [] }: { between?: () => unknown; options?: string[] } = {}): Promise<StorageNotice | null> {
  const { seen } = await checkStorage(t, source, ids);
  await between();
  assert.equal((await t.api("POST /api/storage/remove", { body: { how, targets: seen, options } })).status, 202);
  await until(async () => (await t.api("GET /api/storage")).body.removal === null, 10_000);
  return (await t.api("GET /api/storage")).body.notice;
}
