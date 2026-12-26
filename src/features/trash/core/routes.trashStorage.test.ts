// 使用容量の画面からゴミ箱のものを消す: 選んだものだけを、待たずに完全に消す。消せなかった理由を行と知らせに出す
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import { setup } from "@/app/core/testing/testServer";
import { checkStorage, removeFromStorage } from "@/features/storage/core/testing";
import { tempDir } from "@/foundation/core/testing/tempDir";
import type { PurgeOutcome } from "./kinds";

async function open() {
  const t = setup({ features: ["trash", "chat"] });
  const put = async (name: string, kind: "file" | "session" = "file") => {
    const file = path.join(tempDir(), name);
    fs.writeFileSync(file, "x");
    return t.trashBin.putPath(file, { projectId: t.project.id, kind });
  };
  const rows = async () => (await t.api("GET /api/storage/kinds/:kind", { params: { kind: "trash" } })).body;
  return { ...t, put, rows };
}

test("見出しからまとめて選べ、選んだものだけを消す。チャットを含めば、一緒に消えるものを確かめに出す", async () => {
  const t = await open();
  const [a, b] = [await t.put("a.txt"), await t.put("b.txt")];
  const chat = t.store.chats.create({ project_id: t.project.id, title: "消すチャット", provider: "claude", status: "completed" });
  await t.api("DELETE /api/chats/:chatId", { params: { chatId: chat.id } });
  const chatItem = t.trashBin.items.all().find((i) => i.kind === "chat")!;
  const { groups, items } = await t.rows();
  assert.deepEqual([groups.map((g) => g.select_all), items.every((i) => i.group === groups[0]!.id), items.length], [[true], true, 3]);
  assert.deepEqual((await checkStorage(t, "trash.items", [a.id])).notes, []);
  assert.match((await checkStorage(t, "trash.items", [a.id, chatItem.id])).notes[0]!.text, /会話の記録ごと消えます/);
  assert.equal(await removeFromStorage(t, "trash.items", "purge", [a.id, chatItem.id]), null);
  assert.deepEqual(t.trashBin.items.all().map((i) => i.id), [b.id]);
  assert.equal(fs.existsSync(path.join(t.trashBin.dir, a.id)), false);
  assert.equal(t.store.chats.get(chat.id), undefined);
});

test("消せなかったもの・使われていて外しただけのものは、消した数に入れずに理由を出す", async () => {
  const t = await open();
  const outcomes: Record<string, PurgeOutcome> = { kept: { kind: "kept", reason: "timeout" }, released: { kind: "released" } };
  t.trashBin.registerKind({ kind: "session", purge: (item) => outcomes[item.label] });
  const [kept, released] = [await t.put("kept", "session"), await t.put("released", "session")];
  const notice = await removeFromStorage(t, "trash.items", "purge", [kept.id, released.id]);
  assert.deepEqual(Object.fromEntries(notice!.details.map((d) => [d.label, d.reason])), {
    kept: "完全に消せなかったので、ゴミ箱に残っています（AI の CLI が時間内に答えませんでした）",
    released: "使われているので、消さずにゴミ箱から外しました",
  });
  const { items } = await t.rows();
  assert.deepEqual(items.map((i) => i.label), ["kept"]);
  assert.match(items[0]!.facts.join(), /まだ消せていません（AI の CLI が時間内に答えませんでした）/);
});
