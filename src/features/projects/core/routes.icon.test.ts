// API のテスト: プロジェクトのアイコン（文字と種類の PATCH・画像の保存・外す・読む・共通は 409）
import assert from "node:assert/strict";
import { test } from "vitest";
import { AUTH, setup } from "@/app/core/testing/testServer";
import { tempDir } from "@/foundation/core/testing/tempDir";

const FEATURES = ["projects", "chat", "git", "settings", "childChats", "workplaceMove"] as const;

/** PNG・WebP の頭を持つ、画像の代わりのバイト（ルートは頭だけを見る） */
const png = (body: string) => new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...new TextEncoder().encode(body)]);
const webp = (body: string) => new Uint8Array([...new TextEncoder().encode("RIFF"), 0, 0, 0, 0, ...new TextEncoder().encode("WEBP"), ...new TextEncoder().encode(body)]);

function iconSetup() {
  const ctx = setup({ features: FEATURES });
  const put = (projectId: number, image: Uint8Array, source: Uint8Array, crop: unknown = { x: 10, y: 20, size: 300 }) => {
    const form = new FormData();
    form.append("image", new Blob([new Uint8Array(image)]), "icon.png");
    form.append("source", new Blob([new Uint8Array(source)]), "source.webp");
    // 文字で渡したら JSON にせずそのまま送る（壊れた範囲の確かめ）
    form.append("crop", typeof crop === "string" ? crop : JSON.stringify(crop));
    return ctx.app.request(`/api/projects/${projectId}/icon-image`, { method: "PUT", headers: AUTH, body: form });
  };
  const get = (projectId: number, kind: "icon-image" | "icon-source") => ctx.app.request(`/api/projects/${projectId}/${kind}`, { headers: AUTH });
  return { ...ctx, put, get };
}

test("アイコンの文字と種類: 全角 1 文字か半角 2 文字まで。文字のないまま文字に・画像のないまま画像にはできない", async () => {
  const { api, project } = iconSetup();
  const patch = (body: Record<string, unknown>) => api("PATCH /api/projects/:projectId", { params: { projectId: project.id }, body });
  assert.deepEqual([project.icon_kind, project.icon_text, project.icon_image_at], [null, null, null]);
  assert.equal((await patch({ icon_kind: "text" })).status, 400);
  assert.equal((await patch({ icon_kind: "image" })).status, 400);
  assert.equal((await patch({ icon_text: "KOK" })).status, 400);
  assert.equal((await patch({ icon_text: "開K" })).status, 400);
  assert.equal((await patch({ icon_text: " K" })).status, 400);
  const text = (await patch({ icon_kind: "text", icon_text: "開" })).body;
  assert.deepEqual([text.icon_kind, text.icon_text], ["text", "開"]);
  // 頭文字に戻しても文字は残す
  const initial = (await patch({ icon_kind: null })).body;
  assert.deepEqual([initial.icon_kind, initial.icon_text], [null, "開"]);
  assert.equal((await patch({ icon_kind: "text" })).body.icon_kind, "text");
  // 文字のアイコンのまま文字を消すことはできない
  assert.equal((await patch({ icon_text: null })).status, 400);
  assert.deepEqual((await patch({ icon_kind: null, icon_text: null })).body.icon_text, null);
});

test("アイコンの画像: 保存すると画像のアイコンになり、印の PNG・元の画像・範囲が読める。外すと頭文字に戻る", async () => {
  const { api, project, put, get } = iconSetup();
  const params = { projectId: project.id };
  assert.equal((await get(project.id, "icon-image")).status, 404);
  assert.equal((await api("GET /api/projects/:projectId/icon", { params })).status, 404);

  const saved = await put(project.id, png("印"), webp("元"));
  assert.equal(saved.status, 200);
  const body = (await saved.json()) as { icon_kind: string; icon_image_at: string | null };
  assert.equal(body.icon_kind, "image");
  assert.ok(body.icon_image_at);

  const image = await get(project.id, "icon-image");
  assert.equal(image.headers.get("content-type"), "image/png");
  assert.deepEqual(new Uint8Array(await image.arrayBuffer()), png("印"));
  const source = await get(project.id, "icon-source");
  assert.equal(source.headers.get("content-type"), "image/webp");
  assert.deepEqual(new Uint8Array(await source.arrayBuffer()), webp("元"));
  assert.deepEqual((await api("GET /api/projects/:projectId/icon", { params })).body, { crop: { x: 10, y: 20, size: 300 }, image_at: body.icon_image_at });

  // 文字にしても画像は残り、画像に戻せる
  await api("PATCH /api/projects/:projectId", { params, body: { icon_kind: "text", icon_text: "ko" } });
  assert.equal((await api("PATCH /api/projects/:projectId", { params, body: { icon_kind: "image" } })).body.icon_kind, "image");

  const removed = (await api("DELETE /api/projects/:projectId/icon-image", { params })).body;
  assert.deepEqual([removed.icon_kind, removed.icon_text, removed.icon_image_at], [null, "ko", null]);
  assert.equal((await get(project.id, "icon-image")).status, 404);
  // 文字のアイコンのときに画像を外しても、文字のまま
  await put(project.id, png("印"), webp("元"));
  await api("PATCH /api/projects/:projectId", { params, body: { icon_kind: "text" } });
  assert.equal((await api("DELETE /api/projects/:projectId/icon-image", { params })).body.icon_kind, "text");
});

test("アイコンの画像: PNG でない印・WebP でない元の画像・形の違う範囲は 400", async () => {
  const { project, put } = iconSetup();
  assert.equal((await put(project.id, webp("x"), webp("元"))).status, 400);
  assert.equal((await put(project.id, png("x"), png("元"))).status, 400);
  assert.equal((await put(project.id, png("x"), webp("元"), { x: -1, y: 0, size: 10 })).status, 400);
  assert.equal((await put(project.id, png("x"), webp("元"), { x: 0, y: 0, size: 0 })).status, 400);
  assert.equal((await put(project.id, png("x"), webp("元"), "{x:")).status, 400);
});

test("共通: アイコンの文字・種類・画像は 409 で断る", async () => {
  const { api, store, put } = iconSetup();
  const common = store.projects.create({ name: "共通", repo_path: tempDir(), provider: "claude", kind: "common" });
  const params = { projectId: common.id };
  assert.equal((await api("PATCH /api/projects/:projectId", { params, body: { icon_text: "K" } })).status, 409);
  assert.equal((await api("PATCH /api/projects/:projectId", { params, body: { icon_kind: null } })).status, 409);
  assert.equal((await put(common.id, png("x"), webp("元"))).status, 409);
  assert.equal((await api("DELETE /api/projects/:projectId/icon-image", { params })).status, 409);
});
