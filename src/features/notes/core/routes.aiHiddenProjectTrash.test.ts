// API のテスト: プロジェクトをゴミ箱に入れるときの AI に見せないノートの扱い（残す（初め）/ 一緒に消す）。選んだ値はゴミ箱の行に持ち、
// 本当に消すとき（3 日後の片付け・「今すぐ消す」）に「一緒に消す」ならそのプロジェクトの _ai-hidden/<フォルダ名> を消す。戻せば AI に見せないノートも出る
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import { TRASH_KEEP_MS } from "@shared/trash/types";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { setup } from "@/app/core/testing/testServer";

const FEATURES = ["notes", "settings", "trash", "database", "workplaceMove"] as const;
const HIDDEN = { area: "ai_hidden" } as const;

/** AI に見せないノートを 1 つ持つプロジェクト（ふつうのノートも 1 つ） */
async function projectWithHidden(ctx: ReturnType<typeof setup>, name: string) {
  const project = ctx.store.projects.create({ name, repo_path: tempDir(), provider: "claude" });
  const params = { projectId: project.id };
  await ctx.api("POST /api/projects/:projectId/notes", { params, body: { path: "鍵.md", content: "暗証\n", ...HIDDEN } });
  await ctx.api("POST /api/projects/:projectId/notes", { params, body: { path: "メモ.md", content: "ふつう\n" } });
  return { project, params, hiddenDir: path.join(ctx.k.paths.dataDir, "_ai-hidden", name) };
}

test("プロジェクトのゴミ箱: 「一緒に消す」は行に持ち、戻せば AI に見せないノートも出て、今すぐ消すとフォルダも消える。「残す」は消さない", async () => {
  const ctx = setup({ features: FEATURES });
  const { api, store } = ctx;
  const doomed = await projectWithHidden(ctx, "消す");
  const kept = await projectWithHidden(ctx, "残す");
  const noteDir = (await api("GET /api/projects/:projectId/notes", { params: doomed.params })).body.dir;

  // 一緒に消す: 入れている間は見えなくなるだけで、フォルダは残る（戻せば出る）
  const first = (await api("DELETE /api/projects/:projectId", { params: { projectId: doomed.project.id }, query: { ai_hidden_notes: "delete" } })).body.trash_id;
  assert.deepEqual(store.trash.get(first)?.details, { choices: { ai_hidden_notes: "delete" } });
  assert.ok(fs.existsSync(path.join(doomed.hiddenDir, "鍵.md")));
  await api("POST /api/trash/:itemId/restore", { params: { itemId: first }, body: {} });
  assert.deepEqual((await api("GET /api/projects/:projectId/notes", { params: doomed.params, query: HIDDEN })).body.entries.map((e) => e.path), ["鍵.md"]);

  // もう一度入れて「今すぐ消す」: AI に見せないノートのフォルダも消える（ふつうのノートのフォルダは前と同じく残す）
  const again = (await api("DELETE /api/projects/:projectId", { params: { projectId: doomed.project.id }, query: { ai_hidden_notes: "delete" } })).body.trash_id;
  assert.equal((await api("DELETE /api/trash/:itemId", { params: { itemId: again } })).status, 204);
  assert.equal(store.projects.trashed().some((p) => p.id === doomed.project.id), false);
  assert.equal(fs.existsSync(doomed.hiddenDir), false);
  assert.ok(fs.existsSync(path.join(noteDir, "メモ.md")));

  // 残す（明示）: 本当に消しても AI に見せないノートは残り、ほかのプロジェクトの分にも触らない
  const keepId = (await api("DELETE /api/projects/:projectId", { params: { projectId: kept.project.id }, query: { ai_hidden_notes: "keep" } })).body.trash_id;
  await api("DELETE /api/trash/:itemId", { params: { itemId: keepId } });
  assert.equal(fs.readFileSync(path.join(kept.hiddenDir, "鍵.md"), "utf8"), "暗証\n");
});

test("プロジェクトのゴミ箱: 選ばなければ（AI に見せないノートがないときの確かめ）残し、3 日後の片付けでも「一緒に消す」なら消える。知らない選択は 400", async () => {
  const ctx = setup({ features: FEATURES });
  const { api, store, trashBin, trashClock } = ctx;
  const plain = await projectWithHidden(ctx, "選ばない");
  const swept = await projectWithHidden(ctx, "片付け");
  const empty = store.projects.create({ name: "空", repo_path: tempDir(), provider: "claude" });

  // 知らないキー・取れない値は断る（入れない）
  assert.equal((await api("DELETE /api/projects/:projectId", { params: { projectId: plain.project.id }, query: { ai_hidden_notes: "maybe" } })).status, 400);
  assert.equal((await api("DELETE /api/projects/:projectId", { params: { projectId: plain.project.id }, query: { other: "x" } })).status, 400);
  assert.ok(store.projects.get(plain.project.id));

  const plainId = (await api("DELETE /api/projects/:projectId", { params: { projectId: plain.project.id } })).body.trash_id;
  assert.deepEqual(store.trash.get(plainId)?.details, {});
  await api("DELETE /api/projects/:projectId", { params: { projectId: swept.project.id }, query: { ai_hidden_notes: "delete" } });
  // AI に見せないノートを作ったことがないプロジェクトは「一緒に消す」でも何もしない（決めていないフォルダ名は、ほかと重なりうる）
  await api("DELETE /api/projects/:projectId", { params: { projectId: empty.id }, query: { ai_hidden_notes: "delete" } });

  trashClock.now += TRASH_KEEP_MS + 1;
  await trashBin.sweep();
  assert.equal(store.projects.trashed().length, 0);
  assert.ok(fs.existsSync(path.join(plain.hiddenDir, "鍵.md")));
  assert.equal(fs.existsSync(swept.hiddenDir), false);
  assert.ok(fs.existsSync(path.join(ctx.k.paths.dataDir, "_ai-hidden")));
});

test("プロジェクトのゴミ箱: ほかのプロジェクト（ゴミ箱のものも）が同じ AI に見せないノートのフォルダを使っていれば、「一緒に消す」でも消さない", async () => {
  const ctx = setup({ features: FEATURES });
  const { api, store } = ctx;
  const doomed = await projectWithHidden(ctx, "同じ名前");
  // 前の版で付いた、同じ note_folder のプロジェクト（ノートのフォルダを別の場所にしたもの）
  const twin = store.projects.create({ name: "双子", repo_path: tempDir(), provider: "claude" });
  store.projects.update(twin.id, { note_folder: store.projects.get(doomed.project.id)?.note_folder ?? null, note_dir: tempDir() });
  const id = (await api("DELETE /api/projects/:projectId", { params: { projectId: doomed.project.id }, query: { ai_hidden_notes: "delete" } })).body.trash_id;
  assert.equal((await api("DELETE /api/trash/:itemId", { params: { itemId: id } })).status, 204);
  assert.equal(fs.readFileSync(path.join(doomed.hiddenDir, "鍵.md"), "utf8"), "暗証\n");
});
