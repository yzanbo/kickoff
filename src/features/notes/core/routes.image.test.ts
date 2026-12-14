import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import { AUTH, setup } from "@/app/core/testing/testServer";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { MAX_NOTE_ASSET_BYTES } from "@shared/notes/fileKinds";
import { attachImage } from "./attachImage";
import { noteFiles } from "./service";
import type { NoteArea } from "@shared/notes/areas";

const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAYAAACp8Z5+AAAADElEQVR42mNgoBwAAABEAAHpHptRAAAAAElFTkSuQmCC", "base64");

async function imageSetup(note: string, area: NoteArea = "notes", common = false) {
  const ctx = setup({ features: ["notes", "settings", "trash", "database"] });
  if (common) await ctx.notes.syncCommon();
  const project = common ? ctx.store.projects.list().find((p) => p.kind === "common") : ctx.project;
  assert.ok(project);
  const params = { projectId: project.id };
  await ctx.api("POST /api/projects/:projectId/notes", { params, body: { path: note, content: "本文", area } });
  const { dir } = (await ctx.api("GET /api/projects/:projectId/notes", { params, query: { area } })).body;
  const post = (name: string, data = png, destination = note, target: NoteArea = area) => {
    const body = new FormData();
    body.append("file", new Blob([new Uint8Array(data)], { type: "image/png" }), name);
    const query = new URLSearchParams({ path: destination, area: target });
    return ctx.app.request(`/api/projects/${project.id}/note/image?${query}`, { method: "POST", headers: AUTH, body });
  };
  return { ...ctx, dir, params, post };
}

test("画像は書類の隣に保存し、同名の同時添付でも既存ファイルを守る", async () => {
  const { dir, post } = await imageSetup("調査/メモ.md");
  const original = path.join(dir, "調査/図.png");
  fs.writeFileSync(original, "原本");
  const responses = await Promise.all([post("図.png"), post("図.png")]);
  const files: string[] = [];
  for (const res of responses) {
    assert.equal(res.status, 201);
    const saved = (await res.json()).path;
    files.push(saved);
    assert.deepEqual(fs.readFileSync(path.join(dir, saved)), png);
  }
  assert.deepEqual(files.sort(), ["調査/図 2.png", "調査/図 3.png"]);
  assert.equal(fs.readFileSync(original, "utf8"), "原本");
});

test("画像でないデータ・拡張子違い・見られるだけの書類・消えた書類には保存しない", async () => {
  const { dir, post } = await imageSetup("メモ.html");
  assert.equal((await post("図.png", Buffer.from("<svg/>"))).status, 400);
  assert.equal((await post("図.jpg")).status, 400);
  assert.equal((await post("図.png", png, ".隠し.md")).status, 400);
  assert.equal((await post("図.png", png, "別.txt")).status, 400);
  assert.equal((await post("図.png", png, "なし.md")).status, 404);
  assert.deepEqual(fs.readdirSync(dir), ["メモ.html"]);
});

test("JPEG の印だけで画像データがないときは保存しない", async () => {
  const { dir, post } = await imageSetup("メモ.md");
  const broken = await post("壊れた.jpg", Buffer.from([0xff, 0xd8, 0xff, 0xd9]));
  assert.equal(broken.status, 400);
  assert.match((await broken.json()).error, /JPEG.*読み込めません/);
  assert.equal((await post("正常.png")).status, 201);
  assert.deepEqual(fs.readdirSync(dir).sort(), ["メモ.md", "正常.png"]);
});

for (const common of [false, true]) {
  for (const folder of ["", "調査/"]) {
    test(`画像を添付して読み直す（${common ? "共通" : "プロジェクト"}・${folder || "最上位"}）`, async () => {
      const note = folder + "書類.md";
      const { dir, post, api, params, app } = await imageSetup(note, "notes", common);
      const name = "画面 (試作) #50%.png";
      const rel = folder + name;
      const res = await post(name);
      assert.equal(res.status, 201);
      assert.deepEqual(await res.json(), { path: rel });
      const encoded = rel.split("/").map(encodeURIComponent).join("/");
      const file = await app.request(`/api/projects/${params.projectId}/note/file/${encoded}`, { headers: AUTH });
      assert.equal(file.status, 200);
      assert.equal(file.headers.get("content-type"), "image/png");
      assert.deepEqual(Buffer.from(await file.arrayBuffer()), png);

      const area = "ai_hidden";
      await api("POST /api/projects/:projectId/notes", { params, body: { path: note, area } });
      const hidden = (await api("GET /api/projects/:projectId/notes", { params, query: { area } })).body.dir;
      assert.notEqual(dir, hidden);
      assert.equal(fs.existsSync(path.join(hidden, rel)), false);
      assert.deepEqual(await (await post(name, png, note, area)).json(), { path: rel });
      assert.deepEqual(fs.readFileSync(path.join(hidden, rel)), png);
      assert.deepEqual(fs.readFileSync(path.join(dir, rel)), png);
    });
  }
}

test("置き場の外を指すリンク先に書き込まない", async () => {
  const { dir, post } = await imageSetup("メモ.md");
  const outside = tempDir();
  fs.writeFileSync(path.join(outside, "別.md"), "");
  fs.symlinkSync(outside, path.join(dir, "リンク"));
  assert.equal((await post("図.png", png, "リンク/別.md")).status, 400);
  assert.deepEqual(fs.readdirSync(outside), ["別.md"]);
});

test("画像を作る直前に親フォルダが移動すると添付を止め、元のフォルダを作り直さない", async () => {
  const { dir } = await imageSetup("調査/書類.md");
  const files = noteFiles(dir);
  const moved = {
    ...files,
    async create(...args: Parameters<typeof files.create>) {
      fs.renameSync(path.join(dir, "調査"), path.join(dir, "移動先"));
      return files.create(...args);
    },
  };
  await assert.rejects(attachImage(moved, "調査/書類.md", new File([new Uint8Array(png)], "図.png")), /見つかりません/);
  assert.deepEqual(fs.readdirSync(dir), ["移動先"]);
  assert.deepEqual(fs.readdirSync(path.join(dir, "移動先")), ["書類.md"]);
});

test("画像を作る直前に同じ名前で別の書類が置かれても添付しない", async () => {
  const { dir } = await imageSetup("書類.md");
  const files = noteFiles(dir);
  const replaced = {
    ...files,
    async create(...args: Parameters<typeof files.create>) {
      fs.renameSync(path.join(dir, "書類.md"), path.join(dir, "変更前.md"));
      fs.writeFileSync(path.join(dir, "書類.md"), "別の書類");
      return files.create(...args);
    },
  };
  await assert.rejects(attachImage(replaced, "書類.md", new File([new Uint8Array(png)], "図.png")), /置き換わりました/);
  assert.equal(fs.existsSync(path.join(dir, "図.png")), false);
});

test("容量超過は読み込む前に断り、画像を作らない", async () => {
  const { dir } = await imageSetup("メモ.md");
  class LargeImage extends File {
    override get size() { return MAX_NOTE_ASSET_BYTES + 1; }
  }
  await assert.rejects(attachImage(noteFiles(dir), "メモ.md", new LargeImage([new Uint8Array(png)], "図.png")), /50 MiB/);
  assert.deepEqual(fs.readdirSync(dir), ["メモ.md"]);
});
