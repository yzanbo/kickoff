// チャットの記録の大きさ・一覧の行と、データベース・ゴミ箱と 2 回数えないこと（まとまりの決め方は familyModel.test.ts）
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import type { StorageKind } from "@shared/storage/types";
import { setup, until } from "@/app/core/testing/testServer";
import { tempDir } from "@/foundation/core/testing/tempDir";

type Setup = ReturnType<typeof open>;

function open() {
  const dataDir = tempDir();
  const t = setup({ features: ["chat"], dataDir, dbFile: path.join(dataDir, "kickoff.db") });
  const chat = (title: string, kilobytes: number, parent?: number) => {
    const made = t.store.chats.create({ project_id: t.project.id, title, provider: "claude", status: "completed", ...(parent === undefined ? {} : { parent_chat_id: parent }) });
    for (let i = 0; i < kilobytes; i++) t.store.events.add(made.id, { type: "text", text: `${i}`.padEnd(1000, "x") });
    return made;
  };
  return { ...t, dataDir, chat };
}

async function measure({ api }: Setup) {
  await api("POST /api/storage/measure", { body: {} });
  await until(async () => (await api("GET /api/storage")).body.kinds.every((k) => !k.measuring), 10_000);
  const { kinds } = (await api("GET /api/storage")).body;
  assert.deepEqual(kinds.filter((k) => k.failed), []);
  return (kind: StorageKind) => kinds.find((k) => k.kind === kind)?.bytes ?? 0;
}
/** 一覧の行（チャットの記録は、データベースの空きの行を除く） */
const rows = async ({ api }: Setup, kind: StorageKind) => (await api("GET /api/storage/kinds/:kind", { params: { kind } })).body.items.filter((i) => i.source !== "chat.free");

test("子チャットの分は親の 1 行に足し、大きい順に並べる。使用中のデータベースは記録を除いた残り", async () => {
  const t = open();
  const small = t.chat("小さい", 20);
  const parent = t.chat("親", 100);
  t.chat("子", 200, parent.id);
  const bytes = await measure(t);
  const list = await rows(t, "chats");
  assert.deepEqual(list.map((r) => [r.id, r.label]), [[String(parent.id), "親"], [String(small.id), "小さい"]]);
  assert.ok(list[0].facts.includes("子チャット 1 個も一緒"));
  assert.ok(list[0].size!.bytes > 300_000, `記録の大きさ: ${list[0].size?.bytes}`);
  const files = ["", "-wal", "-shm"].reduce((sum, part) => sum + fs.statSync(path.join(t.dataDir, `kickoff.db${part}`)).blocks * 512, 0);
  assert.ok(Math.abs(bytes("chats") + bytes("database") - files) < 100_000, `${bytes("chats")} + ${bytes("database")} と ${files}`);
});

test("ゴミ箱に入れたチャットの記録は、チャットの記録から引いてゴミ箱で数える", async () => {
  const t = open();
  t.chat("残す", 20);
  const gone = t.chat("消す", 200);
  const before = await measure(t);
  assert.equal((await t.api("DELETE /api/chats/:chatId", { params: { chatId: gone.id } })).status, 200);
  const after = await measure(t);
  assert.deepEqual((await rows(t, "chats")).map((r) => r.label), ["残す"]);
  assert.ok(after("trash") > 200_000 && before("chats") - after("chats") > 200_000, `${after("trash")}・${before("chats")} → ${after("chats")}`);
  const [row] = await rows(t, "trash");
  assert.ok(row.size!.bytes > 200_000);
  assert.equal(row.facts[0], "チャット");
});

test("作業中のチャットは、消せない理由を行に出す（子チャットが作業中でも）", async () => {
  const t = open();
  const parent = t.chat("親", 1);
  const child = t.chat("子", 1, parent.id);
  const release = t.provider.hold();
  await t.api("POST /api/chats/:chatId/messages", { params: { chatId: child.id }, body: { text: "続けて" } });
  await until(() => t.runner.isBusy(child.id));
  assert.equal((await rows(t, "chats"))[0].blocked, "作業中なので消せません");
  release();
  await until(() => !t.runner.isBusy(child.id));
  assert.equal((await rows(t, "chats"))[0].blocked, null);
});
