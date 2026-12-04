// API のテスト: Finder から入れるルート（notes/import）。移す・写す・同じ名前（聞く・両方残す・置き換える）・「.」で始まる名前は入れない・
// 断るもの（相対パス・ないもの・ノートのフォルダの中・自分の中・隠しフォルダ・外のフォルダ・リンク）・AI に見せないノートへ・端末には開かない
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import type { BusEvent } from "@shared/foundation/contract";
import type { NoteImportBody } from "@shared/notes/api";
import { DEVICE_FORBIDDEN } from "@shared/foundation/api/deviceRefusals";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { setup } from "@/app/core/testing/testServer";

const FEATURES = ["notes", "settings", "trash", "database"] as const;

/** ノートのフォルダ（中に「資料」）と、Finder の場所の代わりの外のフォルダを作り、入れるルートを呼ぶ補助を返す */
async function importSetup(features: NonNullable<Parameters<typeof setup>[0]>["features"] = FEATURES) {
  const ctx = setup({ features });
  const params = { projectId: ctx.project.id };
  await ctx.api("POST /api/projects/:projectId/notes", { params, body: { path: "資料", dir: true } });
  const { dir } = (await ctx.api("GET /api/projects/:projectId/notes", { params })).body;
  const outside = tempDir();
  /** 外のフォルダにファイル（中身つき）・フォルダを置き、絶対パスを返す */
  const place = (rel: string, content: string | null = rel) => {
    const abs = path.join(outside, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    if (content === null) fs.mkdirSync(abs, { recursive: true });
    else fs.writeFileSync(abs, content);
    return abs;
  };
  const send = (body: Partial<NoteImportBody> & { sources: string[] }) =>
    ctx.api("POST /api/projects/:projectId/notes/import", { params, body: { dir: "資料", copy: false, ...body } });
  return { ...ctx, params, dir, outside, place, send };
}

test("notes/import: 移すと元はなくなり、入れたパスを返して知らせる。フォルダは中ごと・dir が null ならいちばん上", async () => {
  const { bus, params, dir, place, send } = await importSetup();
  const events: BusEvent[] = [];
  bus.subscribe((e) => events.push(e));
  const file = place("画面.png", "png");
  const folder = place("議事録", null);
  place("議事録/1回目.md", "# 1");

  const res = await send({ sources: [file, folder] });
  assert.equal(res.status, 200);
  assert.deepEqual(res.body, {
    imported: [
      { path: "資料/画面.png", dir: false },
      { path: "資料/議事録", dir: true },
    ],
    conflicts: [],
    skipped: [],
    failed: [],
    trash_sources: [],
  });
  assert.equal(fs.existsSync(file), false);
  assert.equal(fs.existsSync(folder), false);
  assert.equal(fs.readFileSync(path.join(dir, "資料", "画面.png"), "utf8"), "png");
  assert.equal(fs.readFileSync(path.join(dir, "資料", "議事録", "1回目.md"), "utf8"), "# 1");
  assert.ok(events.some((e) => e.type === "notes" && e.project_id === params.projectId && e.path === null));

  const top = place("top.txt", "t");
  assert.deepEqual((await send({ sources: [top], dir: null })).body.imported, [{ path: "top.txt", dir: false }]);
  assert.equal(fs.readFileSync(path.join(dir, "top.txt"), "utf8"), "t");
  assert.ok(events.some((e) => e.type === "notes" && e.path === "top.txt"));
});

test("notes/import: copy なら写し、元はそのまま（macOS のゴミ箱へ頼むものもない）", async () => {
  const { dir, place, send } = await importSetup();
  const folder = place("束", null);
  place("束/a.txt", "a");
  place("束/中/b.txt", "bb");
  const res = await send({ sources: [folder], copy: true });
  assert.deepEqual(res.body.imported, [{ path: "資料/束", dir: true }]);
  assert.deepEqual(res.body.trash_sources, []);
  assert.equal(fs.readFileSync(path.join(folder, "中", "b.txt"), "utf8"), "bb");
  assert.equal(fs.readFileSync(path.join(dir, "資料", "束", "中", "b.txt"), "utf8"), "bb");
});

test("notes/import: 同じ名前は、扱いがなければ何も入れずに名前を返す。両方残すは番号、置き換えるは元を Kickoff のゴミ箱へ", async () => {
  const { api, params, dir, place, send } = await importSetup();
  fs.writeFileSync(path.join(dir, "資料", "A.png"), "前の");
  const file = place("a.png", "新しい");
  const other = place("ほか.txt", "ほか");

  // 大文字・小文字だけの違いも同じ名前（macOS のふつうのディスク）
  const asked = await send({ sources: [file, other] });
  assert.equal(asked.status, 200);
  assert.deepEqual(asked.body, { imported: [], conflicts: ["a.png"], skipped: [], failed: [], trash_sources: [] });
  assert.equal(fs.existsSync(file), true);
  assert.equal(fs.existsSync(other), true);

  const kept = await send({ sources: [file, other], conflict: "keep_both" });
  assert.deepEqual(kept.body.imported.map((i) => i.path), ["資料/a 2.png", "資料/ほか.txt"]);
  assert.equal(fs.readFileSync(path.join(dir, "資料", "A.png"), "utf8"), "前の");
  assert.equal(fs.readFileSync(path.join(dir, "資料", "a 2.png"), "utf8"), "新しい");

  const again = place("a.png", "もっと新しい");
  const replaced = await send({ sources: [again], conflict: "replace" });
  assert.deepEqual(replaced.body.imported, [{ path: "資料/a.png", dir: false }]);
  assert.equal(fs.readFileSync(path.join(dir, "資料", "a.png"), "utf8"), "もっと新しい");
  // 置き換えられたほうは、いまの名前のまま Kickoff のゴミ箱に入る（戻せる）
  const items = (await api("GET /api/projects/:projectId/trash", { params })).body;
  assert.equal(items.length, 1);
  assert.equal(path.basename(items[0]?.origin ?? ""), "A.png");
});

test("notes/import: 落としたものどうしで同じ名前も聞き、両方残す・置き換えるのどちらでも番号を付ける（入れたばかりのものを置き換えない）", async () => {
  const { dir, place, send } = await importSetup();
  const first = place("1/x.txt", "1");
  const second = place("2/x.txt", "2");
  assert.deepEqual((await send({ sources: [first, second] })).body.conflicts, ["x.txt"]);
  const res = await send({ sources: [first, second], conflict: "replace" });
  assert.deepEqual(res.body.imported.map((i) => i.path), ["資料/x.txt", "資料/x 2.txt"]);
  assert.equal(fs.readFileSync(path.join(dir, "資料", "x.txt"), "utf8"), "1");
  assert.equal(fs.readFileSync(path.join(dir, "資料", "x 2.txt"), "utf8"), "2");
});

test("notes/import: 「.」で始まる名前は入れずに返し、ほかは入れる", async () => {
  const { dir, place, send } = await importSetup();
  const env = place(".env", "SECRET=1");
  const note = place("メモ.md", "# メモ");
  const res = await send({ sources: [env, note] });
  assert.deepEqual(res.body.skipped, [env]);
  assert.deepEqual(res.body.imported, [{ path: "資料/メモ.md", dir: false }]);
  assert.equal(fs.existsSync(env), true);
  assert.equal(fs.existsSync(path.join(dir, "資料", ".env")), false);
});

test("notes/import: 相対パス・ないもの・ノートのフォルダの中・自分の中・ノートのフォルダを持つフォルダ・リンク・隠しフォルダ・外のフォルダ・ファイルの中は断り、何も動かさない", async () => {
  const { dir, outside, place, send } = await importSetup();
  const file = place("a.txt", "a");
  fs.writeFileSync(path.join(dir, "資料", "中.md"), "中");
  fs.mkdirSync(path.join(dir, ".隠し"));
  const link = path.join(outside, "リンク");
  fs.symlinkSync(file, link);

  assert.equal((await send({ sources: ["a.txt"] })).status, 400);
  assert.equal((await send({ sources: [file, path.join(outside, "ない.txt")] })).status, 404);
  assert.equal((await send({ sources: [path.join(dir, "資料", "中.md")], dir: null })).status, 400);
  // ノートのフォルダの親（ノートのフォルダを中に持つ）・入れる先そのもの
  assert.equal((await send({ sources: [path.dirname(dir)] })).status, 400);
  assert.equal((await send({ sources: [path.join(dir, "資料")] })).status, 400);
  assert.equal((await send({ sources: [link] })).status, 400);
  assert.equal((await send({ sources: [file], dir: ".隠し" })).status, 400);
  assert.equal((await send({ sources: [file], dir: "../外" })).status, 400);
  assert.equal((await send({ sources: [file], dir: "資料/中.md" })).status, 400);
  assert.equal((await send({ sources: [] })).status, 400);
  // どれも動かしていない
  assert.equal(fs.readFileSync(file, "utf8"), "a");
  assert.equal(fs.readFileSync(path.join(dir, "資料", "中.md"), "utf8"), "中");
  assert.deepEqual(fs.readdirSync(path.join(dir, "資料")), ["中.md"]);
});

test("notes/import: AI に見せないノートへも入れられ、AI に見せないノートの場所の中のものは入れない", async () => {
  const { k, params, api, place, send } = await importSetup();
  const file = place("鍵.txt", "鍵");
  const res = await send({ sources: [file], dir: null, area: "ai_hidden" });
  assert.deepEqual(res.body.imported, [{ path: "鍵.txt", dir: false }]);
  const hidden = (await api("GET /api/projects/:projectId/notes", { params, query: { area: "ai_hidden" } })).body.dir;
  assert.ok(hidden.startsWith(path.join(k.paths.dataDir, "_ai-hidden")));
  assert.equal(fs.readFileSync(path.join(hidden, "鍵.txt"), "utf8"), "鍵");
  // AI に見せないノートからふつうのノートへは、一覧の中で動かす（AI が読めるようになることを確かめるため）
  assert.equal((await send({ sources: [path.join(hidden, "鍵.txt")], dir: null })).status, 400);
});

test("notes/import: 端末（スマホ）のトークンでは 403（Mac の好きなファイルをノートへ動かして、note/raw で持ち出させない）", async () => {
  const { app, store, project, place } = await importSetup([...FEATURES, "devices"]);
  store.settings.update({ mobile_enabled: true });
  const token = "d".repeat(43);
  store.devices.create("Pixel 8", token);
  const headers = { authorization: `Bearer ${token}`, "content-type": "application/json" };
  // ほかのノートのルートは端末にも開く（トークンは通る）
  assert.equal((await app.request(`/api/projects/${project.id}/notes`, { headers })).status, 200);
  const file = place("秘密.txt", "秘密");
  const res = await app.request(`/api/projects/${project.id}/notes/import`, { method: "POST", headers, body: JSON.stringify({ sources: [file], dir: null, copy: true }) });
  assert.equal(res.status, 403);
  assert.equal(((await res.json()) as { code: string }).code, DEVICE_FORBIDDEN);
  assert.equal(fs.existsSync(file), true);
});
