// API のテスト: ほかのプロジェクトへノートを動かすとき（番号付きのタスクのフォルダとタスクの置き場は移さない・受け箱の候補は状態ごと運ぶ）
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import type { InboxItem } from "@shared/tasks/types";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { until } from "@/foundation/core/testing/until";
import { errorOf, setup } from "@/app/core/testing/testServer";

/** タスクの機能と、もう 1 つのプロジェクトを用意したコア */
function setupTransfer() {
  const t = setup({ features: ["tasks", "workplaceMove"] });
  const other = t.store.projects.create({ name: "もう 1 つ", repo_path: tempDir(), provider: "claude" });
  const move = (projectId: number, body: { from: string; to: string; to_project_id: number }) => t.api("POST /api/projects/:projectId/notes/move", { params: { projectId }, body });
  const board = async (projectId: number) => (await t.api("GET /api/projects/:projectId/tasks", { params: { projectId } })).body;
  const inboxOf = async (projectId: number) => (await board(projectId)).inbox.map((i: { path: string; state: string; cancel_reason: string | null }) => [i.path, i.state, i.cancel_reason]);
  const addInbox = (title: string) => t.api("POST /api/projects/:projectId/inbox", { params: { projectId: t.project.id }, body: { title } });
  const setInbox = (file: string, state: "done" | "cancelled", cancel_reason?: string) =>
    t.api("PATCH /api/projects/:projectId/inbox", { params: { projectId: t.project.id }, body: { path: file, state, cancel_reason } });
  /** 受け箱の控えに書いた候補（パスと状態） */
  const inboxBackupOf = async (projectId: number) => {
    const dir = (await t.api("GET /api/projects/:projectId/notes", { params: { projectId } })).body.dir as string;
    const file = path.join(dir, "タスク", "受け箱", ".kickoff-inbox.json");
    return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")).items.map((i: { path: string; state: string }) => [i.path, i.state]) : [];
  };
  return { ...t, other, move, board, inboxOf, addInbox, setInbox, inboxBackupOf };
}

test("ほかのプロジェクトへ: 番号付きのタスクのフォルダとタスクの置き場は、ファイルに触る前に断る（中のファイルは動かせる）", async () => {
  const { api, project, other, move, board } = setupTransfer();
  await api("POST /api/projects/:projectId/tasks", { params: { projectId: project.id }, body: { name: "資料" } });
  const refused = await move(project.id, { from: "タスク/0001_資料", to: "タスク/0001_資料", to_project_id: other.id });
  assert.equal(refused.status, 409);
  assert.match(errorOf(refused), /番号付きのタスクのフォルダ「0001_資料」は、ほかのプロジェクトへ移せません/);
  // 移す先で作ったタスクの参考資料に、元のタスクをプロジェクトの名前付きで足せると案内する
  assert.match(errorOf(refused), new RegExp(`要るときは移す先で新しくタスクを作り、参考資料にタスク「${project.name} 0001」を足してください`));
  const root = await move(project.id, { from: "タスク", to: "タスク", to_project_id: other.id });
  assert.equal(root.status, 409);
  assert.match(errorOf(root), /タスクの置き場/);
  assert.deepEqual((await board(project.id)).tasks.map((t: { folder: string; folder_missing: boolean }) => [t.folder, t.folder_missing]), [["0001_資料", false]]);
  assert.equal((await board(other.id)).exists, false);
  // タスクのフォルダの中のファイルは、ほかのノートと同じく動かせる（タスクはそのまま）
  assert.equal((await move(project.id, { from: "タスク/0001_資料/資料.md", to: "資料.md", to_project_id: other.id })).status, 200);
  assert.equal((await board(project.id)).tasks[0].folder_missing, false);
});

test("共通のノートへ: 番号付きのタスクのフォルダは、行き先を共通のノートと書いて断る", async () => {
  const { api, project, notes, store, move } = setupTransfer();
  await notes.syncCommon();
  const common = store.projects.list().find((p) => p.kind === "common")!;
  await api("POST /api/projects/:projectId/tasks", { params: { projectId: project.id }, body: { name: "資料" } });
  const refused = await move(project.id, { from: "タスク/0001_資料", to: "タスク/0001_資料", to_project_id: common.id });
  assert.equal(refused.status, 409);
  assert.match(errorOf(refused), /「0001_資料」は、共通のノートへ移せません（番号はプロジェクトごとです）。要るときは共通で新しくタスクを作り/);
});

test("ほかのプロジェクトへ: 受け箱の候補は移せて、行き先の受け箱なら済・取消と理由・記録を運び、元の受け箱からは外す（受け箱の外へ動かせば運ばない）", async () => {
  const { project, other, move, board, inboxOf, addInbox, setInbox, inboxBackupOf } = setupTransfer();
  /** 候補の入れた人と記録の [人か AI か, 種類] */
  const recordOf = async (projectId: number, file: string) => {
    const item = (await board(projectId)).inbox.find((i: InboxItem) => i.path === file) as InboxItem | undefined;
    return item && [item.added_by, item.events.map((e) => [e.actor, e.detail.kind])];
  };
  await addInbox("取り消した案");
  await addInbox("済んだ案");
  await setInbox("取り消した案.md", "cancelled", "ほかで直した");
  await setInbox("済んだ案.md", "done");
  assert.equal((await move(project.id, { from: "タスク/受け箱/取り消した案.md", to: "タスク/受け箱/見出し/取り消した案.md", to_project_id: other.id })).status, 200);
  assert.deepEqual(await inboxOf(other.id), [["見出し/取り消した案.md", "cancelled", "ほかで直した"]]);
  // 記録は人と時刻のまま運び、見出しが変わったので変えた記録が足される
  assert.deepEqual(await recordOf(other.id, "見出し/取り消した案.md"), ["user", [["user", "added"], ["user", "moved"]]]);
  assert.deepEqual(await inboxOf(project.id), [["済んだ案.md", "done", null]]);
  await until(async () => JSON.stringify(await inboxBackupOf(other.id)) === JSON.stringify([["見出し/取り消した案.md", "cancelled"]]));
  await until(async () => JSON.stringify(await inboxBackupOf(project.id)) === JSON.stringify([["済んだ案.md", "done"]]));
  // 受け箱の外へ動かすと状態・記録は運ばず、元からも外す（戻しても前の状態にならず、受け箱の外から入れた記録になる）
  assert.equal((await move(project.id, { from: "タスク/受け箱/済んだ案.md", to: "メモ/済んだ案.md", to_project_id: other.id })).status, 200);
  assert.equal((await move(other.id, { from: "メモ/済んだ案.md", to: "タスク/受け箱/済んだ案.md", to_project_id: project.id })).status, 200);
  assert.deepEqual(await inboxOf(project.id), [["済んだ案.md", "open", null]]);
  assert.deepEqual(await recordOf(project.id, "済んだ案.md"), ["user", [["user", "added"]]]);
});
