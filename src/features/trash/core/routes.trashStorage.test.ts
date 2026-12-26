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

test("プロジェクトの行を選ぶと、一緒に消えるほかの行の名前を確かめに出し、確かめのあとで増えていたら消さずに残す", async () => {
  const t = await open();
  const [a, b] = [await t.put("a.txt"), await t.put("b.txt")];
  const { trash_id } = (await t.api("DELETE /api/projects/:projectId", { params: { projectId: t.project.id } })).body;
  const along = (await checkStorage(t, "trash.items", [trash_id, b.id])).notes.find((n) => n.tone === "warning");
  assert.deepEqual([along?.text, along?.items], ["先にゴミ箱に入れた、このプロジェクトのもの 1 件も、一緒に消えます。", ["a.txt"]]);
  const screen = (await t.api("GET /api/trash/projects")).body;
  assert.deepEqual(screen[0]?.project_items.toSorted(), ["a.txt", "b.txt"]);
  const kept = await removeFromStorage(t, "trash.items", "purge", [trash_id], { between: () => t.put("あとから.txt") });
  assert.equal(kept?.details[0]?.reason, "確かめのあとで、一緒に消えるものが増えたので残しました");
  assert.equal(t.trashBin.items.all().length, 4);
  assert.equal(await removeFromStorage(t, "trash.items", "purge", [trash_id]), null);
  assert.deepEqual([t.trashBin.items.all(), fs.existsSync(path.join(t.trashBin.dir, a.id))], [[], false]);
});

test("順番を待っているものは、元に戻せない（戻したものを、消した数に入れない）", async () => {
  const t = await open();
  const gate = Promise.withResolvers<void>();
  const started: string[] = [];
  t.trashBin.registerKind({
    kind: "ai_hidden_note",
    purge: (item) => {
      started.push(item.id);
      return gate.promise;
    },
  });
  const ids = ["a", "b"].map((label) => t.trashBin.addRecord({ project_id: t.project.id, kind: "ai_hidden_note", label }).id);
  const removing = removeFromStorage(t, "trash.items", "purge", ids);
  await until(() => started.length > 0);
  const waiting = ids.find((id) => !started.includes(id))!;
  assert.equal((await t.api("POST /api/trash/:itemId/restore", { params: { itemId: waiting }, body: {} })).status, 409);
  gate.resolve();
  assert.equal(await removing, null);
  assert.deepEqual(t.trashBin.items.all(), []);
});

test("フォルダを消し切れずに止まったら、欠けたまま戻せないようにし、残りは片付けが消すと伝える", async () => {
  const t = await open();
  const dir = path.join(tempDir(), "フォルダ");
  fs.mkdirSync(path.join(dir, "鍵"), { recursive: true });
  for (const name of ["a.txt", "鍵/b.txt"]) fs.writeFileSync(path.join(dir, name), "x");
  const item = await t.trashBin.putPath(dir, { projectId: t.project.id });
  const locked = path.join(t.trashBin.dir, item.id, "item", "フォルダ", "鍵");
  fs.chmodSync(locked, 0o500);
  onTestFinished(() => {
    if (fs.existsSync(locked)) fs.chmodSync(locked, 0o700);
  });
  const notice = await removeFromStorage(t, "trash.items", "purge", [item.id]);
  assert.match(notice?.details[0]?.reason ?? "", /途中まで消しました。元に戻せません。残りは自動で消します/);
  assert.equal((await t.api("POST /api/trash/:itemId/restore", { params: { itemId: item.id }, body: {} })).status, 409);
  fs.chmodSync(locked, 0o700);
  await t.trashBin.sweep();
  assert.equal(t.trashBin.items.get(item.id), null);
});

test("外したディスクにあるものは、行にディスクの名前を出す", async () => {
  const t = await open();
  t.trashBin.items.add({ id: "外付け", project_id: t.project.id, kind: "worktree", label: "外", is_dir: true, details: { place: "/Volumes/kickoff-test-no-disk/.kickoff-trash" } as never, trashed_at: new Date().toISOString() });
  assert.ok((await t.rows()).items[0]?.facts.includes("ディスク「kickoff-test-no-disk」が見えません"));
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
