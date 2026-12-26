// 使用容量の画面からゴミ箱のものを消す: 選んだものだけを、待たずに完全に消す。消せなかった理由を行と知らせに出す
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { onTestFinished, test } from "vitest";
import { setup, until } from "@/app/core/testing/testServer";
import { checkStorage, createStorageStore, removeFromStorage, type JobTarget } from "@/features/storage/core/testing";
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

test("選んだものは、消す順番を決める種類（互いに参照し合う会話）に 1 度に渡す。前のものと一緒に消えたものも、消した数に入れる", async () => {
  const t = await open();
  const together: string[][] = [];
  t.trashBin.registerKind({
    kind: "session",
    purge: () => undefined,
    purgeEach: async (items, purge) => {
      together.push(items.map((i) => i.label).toSorted());
      await purge(items[0]!);
      for (const item of items.slice(1)) t.store.trash.remove(item.id);
    },
  });
  const [a, b] = [await t.put("a", "session"), await t.put("b", "session")];
  const texts: string[] = [];
  onTestFinished(t.k.bus.subscribe((e) => void (e.type === "storage_removed" && texts.push(e.text))));
  assert.equal(await removeFromStorage(t, "trash.items", "purge", [a.id, b.id]), null);
  assert.deepEqual([together, texts], [[["a", "b"]], ["2 件中 2 件を消しました"]]);
});

test("途中で終わったあとの起動: ゴミ箱に入れたものは、消し始めていたかをゴミ箱に聞いて、残りを伝える", async () => {
  const t = await open();
  const [whole, half] = [await t.put("whole"), await t.put("half")];
  t.store.trash.startPurge(half.id, new Date().toISOString());
  const target = (id: string, trash_id: string): JobTarget => ({ source: "chat.records", id, label: id, mark: null, state: "trashed", trash_id, outcome: null });
  const store = createStorageStore(t.k.db);
  store.saveJob({ kind: "chats", how: "purge", options: [], cleanups: [], targets: [target("1", whole.id), target("2", half.id), target("3", "もうない")] });
  t.startFeature("storage");
  await until(() => store.job() === null);
  assert.equal(store.notice()?.text, "前に選んだ 3 件のうち、1 件がゴミ箱に残っています。1 件は途中まで消えていて、元に戻せません（残りは自動で消します）");
});
