// API のテスト: 画面がそのまま表示するファイル（note/raw/*。範囲の応答・種類・PDF の CSP・外へのパス・上限なし）と、一覧の隠しファイル（hidden）・隠しファイルは見るだけ・Office を描く閉じた枠のページ
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import { renderFrameCsp } from "@shared/foundation/renderFrame";
import { OFFICE_FRAME_HTML, OFFICE_FRAME_PATH, OFFICE_FRAME_SCRIPT } from "@shared/notes/officeFrame";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { AUTH, setup } from "@/app/core/testing/testServer";

const FEATURES = ["notes", "settings", "trash", "database"] as const;

/** ノートのフォルダを作り、その場所と、raw のルートを呼ぶ補助を返す */
async function rawSetup() {
  const ctx = setup({ features: FEATURES });
  const params = { projectId: ctx.project.id };
  await ctx.api("POST /api/projects/:projectId/notes", { params, body: { path: "資料", dir: true } });
  const { dir } = (await ctx.api("GET /api/projects/:projectId/notes", { params })).body;
  const get = (rel: string, init: { range?: string; method?: string; prefix?: string } = {}) =>
    ctx.app.request(`/api/projects/${ctx.project.id}/note/${init.prefix ?? "raw"}/${rel}`, {
      method: init.method ?? "GET",
      headers: { ...AUTH, ...(init.range ? { Range: init.range } : {}) },
    });
  return { ...ctx, params, dir, get };
}

test("raw: ファイルをそのまま返す（種類・Accept-Ranges・大きさ・nosniff・no-cache・sandbox の CSP）。Range に 206、外れたら 416", async () => {
  const { dir, get } = await rawSetup();
  const bytes = Buffer.from("0123456789");
  fs.writeFileSync(path.join(dir, "資料", "録画 #1.mp4"), bytes);
  const rel = `${encodeURIComponent("資料")}/${encodeURIComponent("録画 #1.mp4")}`;

  const full = await get(rel);
  assert.equal(full.status, 200);
  assert.equal(full.headers.get("content-type"), "video/mp4");
  assert.equal(full.headers.get("accept-ranges"), "bytes");
  assert.equal(full.headers.get("content-length"), "10");
  assert.equal(full.headers.get("x-content-type-options"), "nosniff");
  assert.equal(full.headers.get("cache-control"), "no-cache");
  assert.equal(full.headers.get("content-security-policy"), "sandbox");
  assert.equal(full.headers.get("content-range"), null);
  assert.deepEqual(Buffer.from(await full.arrayBuffer()), bytes);

  const part = await get(rel, { range: "bytes=2-5" });
  assert.equal(part.status, 206);
  assert.equal(part.headers.get("content-range"), "bytes 2-5/10");
  assert.equal(part.headers.get("content-length"), "4");
  assert.equal(await part.text(), "2345");
  // 始まりだけ・末尾から N バイト
  assert.equal(await (await get(rel, { range: "bytes=7-" })).text(), "789");
  const suffix = await get(rel, { range: "bytes=-3" });
  assert.equal(suffix.headers.get("content-range"), "bytes 7-9/10");
  assert.equal(await suffix.text(), "789");
  // 複数の範囲・読めない見出しは全体を 200 で返す
  const multi = await get(rel, { range: "bytes=0-1,4-5" });
  assert.equal(multi.status, 200);
  assert.equal(await multi.text(), "0123456789");

  // ファイルの外は 416（全体の大きさを Content-Range で伝える）
  const outside = await get(rel, { range: "bytes=10-" });
  assert.equal(outside.status, 416);
  assert.equal(outside.headers.get("content-range"), "bytes */10");
  assert.equal(await outside.text(), "");
  // HEAD は中身を返さず、大きさだけ
  const head = await get(rel, { method: "HEAD" });
  assert.equal(head.status, 200);
  assert.equal(head.headers.get("content-length"), "10");
  assert.equal(await head.text(), "");
});

test("raw: 種類は拡張子から（画像・音声・CSV・知らないもの）。PDF だけ CSP を付けない（Chromium は sandbox の文書で PDF を描かない）", async () => {
  const { dir, get } = await rawSetup();
  const files: [string, string][] = [
    ["図.PNG", "image/png"],
    ["図.svg", "image/svg+xml"],
    ["録音.m4a", "audio/mp4"],
    ["表.csv", "text/csv; charset=utf-8"],
    ["文書.docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"],
    ["固め.zip", "application/octet-stream"],
  ];
  for (const [name, type] of files) {
    fs.writeFileSync(path.join(dir, name), "x");
    const res = await get(encodeURIComponent(name));
    assert.equal(res.headers.get("content-type"), type, name);
    assert.equal(res.headers.get("content-security-policy"), "sandbox", name);
    await res.arrayBuffer();
  }
  fs.writeFileSync(path.join(dir, "仕様.pdf"), "%PDF-1.4\n");
  const pdf = await get(encodeURIComponent("仕様.pdf"));
  assert.equal(pdf.status, 200);
  assert.equal(pdf.headers.get("content-type"), "application/pdf");
  assert.equal(pdf.headers.get("content-security-policy"), null);
  assert.equal(pdf.headers.get("x-content-type-options"), "nosniff");
  assert.equal(await pdf.text(), "%PDF-1.4\n");
  // 空のファイルは中身なしの 200
  fs.writeFileSync(path.join(dir, "空.txt"), "");
  const empty = await get(encodeURIComponent("空.txt"));
  assert.equal(empty.status, 200);
  assert.equal(empty.headers.get("content-length"), "0");
  assert.equal(await empty.text(), "");
});

test("raw: 大きさの上限なし（HTML のノートが読むルートの上限 50 MB を超えても、流して返す）", async () => {
  const { dir, get } = await rawSetup();
  const size = 60 * 1024 * 1024;
  // 中身を書かずに大きさだけを持つファイル（テストを重くしない）
  fs.writeFileSync(path.join(dir, "長い.mov"), "");
  fs.truncateSync(path.join(dir, "長い.mov"), size);
  const name = encodeURIComponent("長い.mov");
  const asset = await get(name, { prefix: "file" });
  assert.equal(asset.status, 400);
  await asset.text();
  const head = await get(name, { method: "HEAD" });
  assert.equal(head.status, 200);
  assert.equal(head.headers.get("content-length"), String(size));
  await head.text();
  const tail = await get(name, { range: "bytes=-4" });
  assert.equal(tail.status, 206);
  assert.equal(tail.headers.get("content-range"), `bytes ${size - 4}-${size - 1}/${size}`);
  assert.equal((await tail.arrayBuffer()).byteLength, 4);
});

test("raw: ノートのフォルダの外は読ませない（字面・リンクの先）。ない・フォルダは 404、隠しファイルは読める、トークンがなければ 401", async () => {
  const { app, project, dir, get } = await rawSetup();
  const outside = tempDir();
  fs.writeFileSync(path.join(outside, "秘密.png"), "secret");
  fs.symlinkSync(path.join(outside, "秘密.png"), path.join(dir, "外への.png"));
  fs.writeFileSync(path.join(dir, "資料", "中.png"), "inside");
  fs.symlinkSync(path.join(dir, "資料", "中.png"), path.join(dir, "中への.png"));

  for (const rel of ["..%2F..%2Fsecret", "..%2F%E5%A4%96", "%E0%A4%A", encodeURIComponent("外への.png")]) {
    const res = await get(rel);
    assert.equal(res.status, 400, rel);
    assert.doesNotMatch(await res.text(), /secret/);
  }
  assert.equal(await (await get(encodeURIComponent("中への.png"))).text(), "inside");
  assert.equal((await get(encodeURIComponent("ない.png"))).status, 404);
  assert.equal((await get(encodeURIComponent("資料"))).status, 404);

  fs.writeFileSync(path.join(dir, ".env"), "A=1\n");
  const hidden = await get(".env");
  assert.equal(hidden.status, 200);
  assert.equal(await hidden.text(), "A=1\n");

  assert.equal((await app.request(`/api/projects/${project.id}/note/raw/.env`)).status, 401);
});

test("raw: AI に見せないノートは note/ai-hidden/raw/*（ふつうのノートのルートからは読めない）", async () => {
  const { api, params, get } = await rawSetup();
  await api("POST /api/projects/:projectId/notes", { params, body: { path: "鍵.md", content: "暗証\n", area: "ai_hidden" } });
  const hiddenDir = (await api("GET /api/projects/:projectId/notes", { params, query: { area: "ai_hidden" } })).body.dir;
  fs.writeFileSync(path.join(hiddenDir, "通帳.png"), "png");
  const name = encodeURIComponent("通帳.png");
  const res = await get(name, { prefix: "ai-hidden/raw", range: "bytes=0-1" });
  assert.equal(res.status, 206);
  assert.equal(await res.text(), "pn");
  assert.equal((await get(name)).status, 404);
});

test("一覧の隠しファイル: hidden=1 のときだけ「.」で始まるファイル・フォルダも出す（隠しフォルダは行だけで中は読まない）", async () => {
  const { api, params, dir } = await rawSetup();
  fs.writeFileSync(path.join(dir, "資料", "計画.md"), "# 計画\n");
  fs.writeFileSync(path.join(dir, "資料", ".DS_Store"), "x");
  fs.writeFileSync(path.join(dir, ".env"), "A=1\n");
  fs.mkdirSync(path.join(dir, ".git", "objects"), { recursive: true });
  fs.writeFileSync(path.join(dir, ".git", "config"), "[core]\n");
  const list = async (query: { hidden?: "0" | "1" }) =>
    (await api("GET /api/projects/:projectId/notes", { params, query })).body.entries.map((e) => [e.path, e.dir]);

  const visible = [["資料", true], ["資料/計画.md", false]];
  assert.deepEqual(await list({}), visible);
  assert.deepEqual(await list({ hidden: "0" }), visible);
  const all = await list({ hidden: "1" });
  assert.deepEqual(all.toSorted(), [[".env", false], [".git", true], ["資料", true], ["資料/.DS_Store", false], ["資料/計画.md", false]].toSorted());
  // 隠しフォルダの中（.git/config・.git/objects）は出さない
  assert.ok(!all.some(([p]) => String(p).startsWith(".git/")));
});

test("隠しファイルは見るだけ: 保存・動かす・ゴミ箱・名前の変更は 400（中身は変わらない）", async () => {
  const { api, params, dir } = await rawSetup();
  fs.writeFileSync(path.join(dir, ".env"), "A=1\n");
  fs.writeFileSync(path.join(dir, "資料", ".メモ.md"), "# 隠し\n");
  const read = (await api("GET /api/projects/:projectId/note", { params, query: { path: ".env" } })).body;
  assert.equal(read.content, "A=1\n");

  assert.equal((await api("PUT /api/projects/:projectId/note", { params, body: { path: ".env", content: "A=2\n", base_hash: read.hash } })).status, 400);
  assert.equal((await api("PUT /api/projects/:projectId/note", { params, body: { path: "資料/.メモ.md", content: "上書き", base_hash: null } })).status, 400);
  assert.equal((await api("POST /api/projects/:projectId/notes/move", { params, body: { from: ".env", to: "env.txt" } })).status, 400);
  assert.equal((await api("DELETE /api/projects/:projectId/note", { params, query: { path: ".env" } })).status, 400);
  assert.equal(fs.readFileSync(path.join(dir, ".env"), "utf8"), "A=1\n");
  assert.equal(fs.readFileSync(path.join(dir, "資料", ".メモ.md"), "utf8"), "# 隠し\n");
});

test("Office を描く枠のページ（/office-frame）は認証の外で、中のスクリプトのハッシュだけを許し外へ通信しない CSP と no-store で返す", async () => {
  const { app } = setup({ features: FEATURES });
  const res = await app.request(OFFICE_FRAME_PATH);
  assert.equal(res.status, 200);
  const hash = createHash("sha256").update(OFFICE_FRAME_SCRIPT, "utf8").digest("base64");
  assert.equal(res.headers.get("content-security-policy"), renderFrameCsp(hash));
  assert.match(res.headers.get("content-security-policy") ?? "", /connect-src 'none'/);
  assert.equal(res.headers.get("cache-control"), "no-store");
  assert.equal(res.headers.get("x-content-type-options"), "nosniff");
  assert.equal(await res.text(), OFFICE_FRAME_HTML);
});
