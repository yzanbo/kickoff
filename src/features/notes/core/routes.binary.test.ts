// API のテスト: Excel のファイルを画面が作ったバイトで保存するルート（note/binary）。書く前に元の写しを Kickoff のゴミ箱に控える・指紋で 409・
// 隠しファイル・外へのパス・ほかの種類・zip でないバイトは断る・AI に見せないノートは AI に渡さない置き場へ控える
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import type { BusEvent } from "@shared/foundation/contract";
import type { NoteArea } from "@shared/notes/areas";
import { AUTH, setup } from "@/app/core/testing/testServer";

const FEATURES = ["notes", "settings", "trash", "database"] as const;

/** zip の頭を持つ、Excel のファイルの代わりのバイト（ルートは中身の zip を読まない） */
const xlsxBytes = (body: string) => Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.from(body)]);
const sha1 = (data: Uint8Array) => createHash("sha1").update(data).digest("hex");

/** ノートのフォルダ（置き場ごと）を作り、ファイルを置く補助と、保存のルートを multipart で呼ぶ補助を返す */
async function binarySetup(area: NoteArea = "notes") {
  const ctx = setup({ features: FEATURES });
  const params = { projectId: ctx.project.id };
  const query: { area?: NoteArea } = area === "notes" ? {} : { area };
  await ctx.api("POST /api/projects/:projectId/notes", { params, body: { path: "表", dir: true, ...query } });
  const { dir } = (await ctx.api("GET /api/projects/:projectId/notes", { params, query })).body;
  const place = (rel: string, data: Uint8Array) => fs.writeFileSync(path.join(dir, rel), data);
  const put = (rel: string, data: Uint8Array | null, baseHash?: string) => {
    const form = new FormData();
    if (data) form.append("file", new Blob([new Uint8Array(data)]), "book.xlsx");
    const search = new URLSearchParams({ path: rel, ...(baseHash ? { base_hash: baseHash } : {}), ...(query.area ? { area: query.area } : {}) });
    return ctx.app.request(`/api/projects/${ctx.project.id}/note/binary?${search}`, { method: "PUT", headers: AUTH, body: form });
  };
  return { ...ctx, params, dir, place, put };
}

test("note/binary: 指紋が合えば書き、書く前の元の写しを Kickoff のゴミ箱に控える（元の場所は変えない）。戻すと同じ名前があるので別の名前で戻せる", async () => {
  const { api, bus, params, dir, place, put, trashBin } = await binarySetup();
  const events: BusEvent[] = [];
  bus.subscribe((e) => events.push(e));
  const before = xlsxBytes("元の表");
  place("表/売上.xlsx", before);
  const after = xlsxBytes("直した表");

  const res = await put("表/売上.xlsx", after, sha1(before));
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { hash: sha1(after) });
  const file = path.join(dir, "表", "売上.xlsx");
  assert.deepEqual(fs.readFileSync(file), after);
  assert.ok(events.some((e) => e.type === "notes" && e.project_id === params.projectId && e.path === "表/売上.xlsx"));

  // 控えはプロジェクトのゴミ箱に 1 行（元の場所はいまのファイル・中身は書く前のもの）
  const items = (await api("GET /api/projects/:projectId/trash", { params })).body;
  assert.equal(items.length, 1);
  assert.equal(items[0].label, "売上.xlsx（保存する前の控え）");
  assert.equal(items[0].origin, fs.realpathSync(file));
  assert.deepEqual(fs.readFileSync(path.join(trashBin.dir, items[0].id, "item", "売上.xlsx")), before);
  // 戻すときは、いまのファイルを上書きしない（409）。別の名前なら戻せる
  assert.equal((await api("POST /api/trash/:itemId/restore", { params: { itemId: items[0].id }, body: {} })).status, 409);
  const restored = (await api("POST /api/trash/:itemId/restore", { params: { itemId: items[0].id }, body: { rename: true } })).body.path;
  assert.ok(restored && restored !== items[0].origin);
  assert.deepEqual(fs.readFileSync(restored), before);
  assert.deepEqual(fs.readFileSync(file), after);

  // 指紋を省けば上書き（ほかで変わっていても）
  place("表/売上.xlsx", xlsxBytes("外で直した"));
  assert.equal((await put("表/売上.xlsx", xlsxBytes("上書き"))).status, 200);
  assert.deepEqual(fs.readFileSync(file), xlsxBytes("上書き"));
});

test("note/binary: 開いたあとで外で変わっていれば 409 で書かず、控えも入れない", async () => {
  const { api, params, dir, place, put } = await binarySetup();
  const opened = xlsxBytes("開いたとき");
  place("表/a.xlsx", xlsxBytes("外で直した"));
  const res = await put("表/a.xlsx", xlsxBytes("中で直した"), sha1(opened));
  assert.equal(res.status, 409);
  assert.deepEqual(fs.readFileSync(path.join(dir, "表", "a.xlsx")), xlsxBytes("外で直した"));
  assert.deepEqual((await api("GET /api/projects/:projectId/trash", { params })).body, []);
});

test("note/binary: 隠しファイル・外へのパス・ないファイル・Excel でない種類・zip でないバイト・中身なしは断る", async () => {
  const { api, params, dir, place, put } = await binarySetup();
  const data = xlsxBytes("表");
  place(".隠し.xlsx", data);
  place("表/a.xlsx", data);
  place("表/a.docx", data);
  assert.equal((await put(".隠し.xlsx", data, sha1(data))).status, 400);
  assert.equal((await put("表/.隠し/a.xlsx", data)).status, 400);
  assert.equal((await put("../外.xlsx", data)).status, 400);
  assert.equal((await put(path.join(dir, "表", "a.xlsx"), data)).status, 400);
  assert.equal((await put("表/ない.xlsx", data)).status, 404);
  assert.equal((await put("表/a.docx", data, sha1(data))).status, 400);
  assert.equal((await put("表/a.xlsx", Buffer.from("zip ではない"), sha1(data))).status, 400);
  assert.equal((await put("表/a.xlsx", null, sha1(data))).status, 400);
  // どれも書かず、控えも入れない
  assert.deepEqual(fs.readFileSync(path.join(dir, ".隠し.xlsx")), data);
  assert.deepEqual(fs.readFileSync(path.join(dir, "表", "a.xlsx")), data);
  assert.deepEqual((await api("GET /api/projects/:projectId/trash", { params })).body, []);
});

test("note/binary: AI に見せないノートも同じルートで書け、控えは AI に渡さない置き場（ai_hidden_note）に入れる", async () => {
  const { api, k, params, dir, place, put, trashBin } = await binarySetup("ai_hidden");
  const before = xlsxBytes("鍵の表");
  place("表/鍵.xlsx", before);
  assert.equal((await put("表/鍵.xlsx", xlsxBytes("直した"), sha1(before))).status, 200);
  assert.deepEqual(fs.readFileSync(path.join(dir, "表", "鍵.xlsx")), xlsxBytes("直した"));
  const item = (await api("GET /api/projects/:projectId/trash", { params })).body.find((i) => i.label === "鍵.xlsx（保存する前の控え）");
  assert.equal(item?.kind, "ai_hidden_note");
  // Kickoff のゴミ箱の置き場（AI の kickoff-trash が書ける）には入れない
  assert.equal(fs.existsSync(path.join(trashBin.dir, item.id)), false);
  assert.deepEqual(fs.readFileSync(path.join(k.paths.dataDir, "_ai-hidden", ".trash", item.id, "item", "鍵.xlsx")), before);
});
