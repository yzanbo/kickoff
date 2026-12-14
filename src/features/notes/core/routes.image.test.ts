import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import { AUTH, setup } from "@/app/core/testing/testServer";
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
