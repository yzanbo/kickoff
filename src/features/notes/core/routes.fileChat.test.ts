// API のテスト: ノートでないファイル（画像・PDF・Office など）のノートのチャット（作れる・隠しファイルは断る・AI に種類ごとの読み方を伝える・
// 名前の変更・移動・ゴミ箱で付いていく）と、チャットに足す写しの種類（文字のファイルは text/plain・CSV は text/csv・画像などは断る）
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import { setup } from "@/app/core/testing/testServer";
import { chatOf, untilIdle } from "@/features/chat/core/testing";

const FEATURES = ["notes", "settings", "trash", "database"] as const;

/** ノートのフォルダにファイルを置き、ノートのチャットを始める補助を返す */
async function fileChatSetup() {
  const ctx = setup({ features: FEATURES });
  const params = { projectId: ctx.project.id };
  await ctx.api("POST /api/projects/:projectId/notes", { params, body: { path: "図", dir: true } });
  const { dir } = (await ctx.api("GET /api/projects/:projectId/notes", { params })).body;
  const place = (rel: string, data: string) => {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), data);
  };
  const startChat = (rel: string) => ctx.api("POST /api/projects/:projectId/note/chat", { params, body: { path: rel, text: "要約して" } });
  return { ...ctx, params, dir, place, startChat };
}

test("ノートのチャット: 画像・PDF・Excel・動画にも作れ、AI に種類ごとの読み方を伝える（隠しファイルは 400）", async () => {
  const ctx = await fileChatSetup();
  const { place, startChat, provider } = ctx;
  const cases: [string, RegExp][] = [
    ["図/写真.png", /このファイルは画像です.*Read でそのまま見られます/],
    ["仕様.pdf", /このファイルは PDF です.*Read でそのまま読めます/],
    ["売上.xlsx", /このファイルは Excel のブックです.*unzip -p/],
    ["録画.mov", /このファイルは動画です.*ffprobe/],
  ];
  for (const [rel, guide] of cases) {
    place(rel, "x");
    const created = await startChat(rel);
    assert.equal(created.status, 201, rel);
    assert.equal(created.body.note_path, rel);
    await untilIdle(ctx, created.body.id);
    assert.match(provider.lastSystemPrompt, guide, rel);
    // 中身を一緒に書くノートの言い方・引用の説明ではなく、ファイルについての質問に答え、直す前に確かめる
    assert.ok(provider.lastSystemPrompt.includes(`ノートのフォルダのファイル \``), rel);
    assert.ok(provider.lastSystemPrompt.includes("直す前に利用者に確かめ、壊さないよう先に写しを作ってください"), rel);
    assert.ok(!provider.lastSystemPrompt.includes("利用者が引用（> で始まる行）"), rel);
  }
  // 隠しファイル（隠しフォルダの中も）は見るだけなので作れない
  place(".隠し.png", "x");
  place("図/.メモ.md", "# 隠し\n");
  for (const rel of [".隠し.png", "図/.メモ.md"]) assert.equal((await startChat(rel)).status, 400, rel);
});

test("ノートのチャット: 文字のファイル・CSV は、ノートと同じく中身を一緒に作る言い方で、種類の読み方を添える", async () => {
  const ctx = await fileChatSetup();
  const { place, startChat, provider } = ctx;
  for (const [rel, guide] of [["設定.json", /このファイルは文字のファイルです/], ["表.csv", /このファイルは CSV の表です/]] as const) {
    place(rel, "a,b\n");
    const created = await startChat(rel);
    assert.equal(created.status, 201, rel);
    await untilIdle(ctx, created.body.id);
    assert.match(provider.lastSystemPrompt, guide, rel);
    assert.ok(provider.lastSystemPrompt.includes("このノートの中身を一緒に作ってください"), rel);
    assert.ok(provider.lastSystemPrompt.includes("利用者が引用（> で始まる行）"), rel);
  }
});

test("ノートのチャット: 画像のチャットも、フォルダの名前の変更・名前の変更で付け替わり、ゴミ箱でアーカイブする", async () => {
  const ctx = await fileChatSetup();
  const { api, params, place, startChat, store } = ctx;
  place("図/写真.png", "x");
  const created = (await startChat("図/写真.png")).body;
  await untilIdle(ctx, created.id);
  await api("POST /api/projects/:projectId/notes/move", { params, body: { from: "図", to: "画像" } });
  assert.equal((await chatOf(ctx, created.id)).note_path, "画像/写真.png");
  await api("POST /api/projects/:projectId/notes/move", { params, body: { from: "画像/写真.png", to: "画像/集合写真.png" } });
  assert.equal((await chatOf(ctx, created.id)).note_path, "画像/集合写真.png");
  const trashed = await api("DELETE /api/projects/:projectId/note", { params, query: { path: "画像/集合写真.png" } });
  assert.equal(store.chats.get(created.id), undefined);
  assert.deepEqual(store.chats.trashedWith(trashed.body.trash_id).map((c) => c.id), [created.id]);
});

test("チャットに足す写し: 種類は文字のファイルが text/plain・CSV が text/csv・draw.io の図が text/xml（ノートは今のまま）。画像・PDF・Office などは 400（断る文に足せる種類を挙げる）", async () => {
  const { api, params, place } = await fileChatSetup();
  const expected: [string, string][] = [["設計.md", "text/markdown"], ["資料.html", "text/html"], ["メモ.txt", "text/plain"], ["表.csv", "text/csv"], ["表.tsv", "text/csv"], ["構成.drawio", "text/xml"]];
  for (const [rel, mime] of expected) {
    place(rel, "a\n");
    const res = await api("POST /api/projects/:projectId/note/snapshot", { params, body: { path: rel } });
    assert.equal(res.status, 201, rel);
    assert.equal(res.body.mime, mime, rel);
  }
  for (const rel of ["図/写真.png", "仕様.pdf", "売上.xlsx", "文書.docx", "録画.mov", "文書.pages"]) {
    place(rel, "x");
    const res = await api("POST /api/projects/:projectId/note/snapshot", { params, body: { path: rel } });
    assert.equal(res.status, 400, rel);
    assert.match((res.body as unknown as { error: string }).error, /ノート・CSV・draw\.io の図・文字のファイル/, rel);
  }
});
