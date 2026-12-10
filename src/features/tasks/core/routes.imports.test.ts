// API のテスト: 取り込み待ちの取り込み（印から・控えから・同じ番号のフォルダ・名前が番号で始まるチャット・まとめて取り込む）。共通の準備は testing/testServer.ts
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import type { Chat } from "@shared/chat/types";
import type { TaskDetail, TaskEventDetail } from "@shared/tasks/types";
import { setup } from "@/app/core/testing/testServer";

function setupImports() {
  const t = setup({ features: ["tasks"] });
  const projectId = t.project.id;
  const root = path.join(t.noteFake.defaultDir, t.project.name, "タスク");
  const board = async () => (await t.api("GET /api/projects/:projectId/tasks", { params: { projectId } })).body;
  const detail = async (number: number) => (await t.api("GET /api/projects/:projectId/tasks/:number", { params: { projectId, number } })).body as TaskDetail;
  const importFolders = async (...folders: string[]) => (await t.api("POST /api/projects/:projectId/task-imports", { params: { projectId }, body: { folders } })).body;
  /** タスクの置き場にフォルダと中のファイルを作る（Kickoff の外で置いたもの） */
  const folder = (name: string, files: Record<string, string> = {}) => {
    fs.mkdirSync(path.join(root, name), { recursive: true });
    for (const [file, content] of Object.entries(files)) fs.writeFileSync(path.join(root, name, file), content);
  };
  const chat = (title: string): Chat => t.store.chats.create({ project_id: projectId, provider: "claude", title, status: "completed" });
  const kinds = async (number: number) => (await detail(number)).events.map((e) => e.detail.kind);
  return { ...t, projectId, root, board, detail, importFolders, folder, chat, kinds };
}

test("印から取り込む: 印を状態にし、フォルダと中の同じ名前のファイルから印を外す（ほかのファイルは変えない）。一覧を読むだけでは取り込まない", async () => {
  const { root, board, detail, importFolders, folder, kinds } = setupImports();
  folder("0083_【仕様済】移したもの", { "【仕様済】移したもの.md": "仕様", "メモ.md": "メモ" });
  folder("0043_【取消】古い案");
  await board();
  assert.deepEqual((await board()).tasks, []);

  const result = await importFolders("0083_【仕様済】移したもの", "0043_【取消】古い案");
  assert.deepEqual(result, { imported: [83, 43], failed: [] });
  assert.deepEqual(fs.readdirSync(path.join(root, "0083_移したもの")).filter((f) => !f.startsWith(".")).sort(), ["メモ.md", "移したもの.md"]);
  assert.equal(fs.existsSync(path.join(root, "0083_【仕様済】移したもの")), false);
  const ready = (await detail(83)).task;
  assert.deepEqual([ready.name, ready.folder, ready.state, ready.steps_confirmed_at !== null], ["移したもの", "0083_移したもの", "ready", true]);
  // 理由の書かれていない取消のまま取り込む（1 件の画面が「理由が書かれていません」と出す）
  const cancelled = (await detail(43)).task;
  assert.deepEqual([cancelled.name, cancelled.state, cancelled.cancel_reason, cancelled.steps_confirmed_at], ["古い案", "cancelled", null, null]);
  assert.deepEqual(await kinds(83), ["imported"]);
  assert.deepEqual((await detail(83)).events[0]?.detail, { kind: "imported", from_backup: false });
  assert.equal(JSON.parse(fs.readFileSync(path.join(root, "0083_移したもの", ".kickoff-task.json"), "utf8")).state, "ready");
  assert.deepEqual((await board()).pending, []);
});

test("控えから戻す: 状態・理由・ステップとチェック・参考資料・状態の記録を控えのとおりに戻す（印より控え。印は名前から外す）", async () => {
  const { importFolders, folder, detail, board } = setupImports();
  const backup = {
    kind: "kickoff-task",
    version: 1,
    number: 6,
    name: "控えあり",
    state: "running",
    state_changed_at: "2026-11-02T00:00:00.000Z",
    cancel_reason: "前に書いた理由",
    steps_confirmed_at: "2026-11-01T00:00:00.000Z",
    steps: [
      { text: "一つ目", checked_at: "2026-11-03T00:00:00.000Z", checked_by: "ai" },
      { text: "二つ目", checked_at: null, checked_by: null },
    ],
    refs: [{ kind: "url", target: "https://example.com", memo: "なぜ" }],
    history: [{ from: "ready", to: "running", reason: null, actor: "ai", at: "2026-11-02T00:00:00.000Z" }],
  };
  folder("0006_【済】控えあり", { ".kickoff-task.json": JSON.stringify(backup) });
  assert.deepEqual((await board()).pending.map((p) => [p.number, p.mark, p.backup]), [[6, "done", { state: "running", steps_total: 2, steps_checked: 1 }]]);

  assert.deepEqual(await importFolders("0006_【済】控えあり"), { imported: [6], failed: [] });
  const d = await detail(6);
  assert.deepEqual([d.task.folder, d.task.state, d.task.state_changed_at, d.task.cancel_reason, d.task.steps_confirmed_at], [
    "0006_控えあり",
    "running",
    "2026-11-02T00:00:00.000Z",
    "前に書いた理由",
    "2026-11-01T00:00:00.000Z",
  ]);
  assert.deepEqual(
    d.steps.map((s) => [s.text, s.checked_at, s.checked_by]),
    [
      ["一つ目", "2026-11-03T00:00:00.000Z", "ai"],
      ["二つ目", null, null],
    ],
  );
  assert.deepEqual(d.refs.map((r) => [r.kind, r.target, r.memo]), [["url", "https://example.com", "なぜ"]]);
  const records: [TaskEventDetail, string, string][] = d.events.map((e) => [e.detail, e.actor, e.created_at]);
  assert.deepEqual(records[0], [{ kind: "state", from: "ready", to: "running", reason: null }, "ai", "2026-11-02T00:00:00.000Z"]);
  assert.deepEqual(records[1]?.slice(0, 2), [{ kind: "imported", from_backup: true }, "user"]);
});

test("消したタスク: フォルダはゴミ箱から戻せ、戻すと取り込み待ちに出て控えから戻せる。つないだチャットは消さず、戻しても戻らない", async () => {
  const { api, projectId, root, board, detail, importFolders, chat, store } = setupImports();
  await api("POST /api/projects/:projectId/tasks", { params: { projectId }, body: { name: "消す" } });
  const params = { projectId, number: 1 };
  await api("POST /api/projects/:projectId/tasks/:number/steps", { params, body: { text: "調べる" } });
  const linked = chat("相談");
  await api("POST /api/projects/:projectId/tasks/:number/chats", { params, body: { chat_id: linked.id } });
  assert.equal((await api("DELETE /api/projects/:projectId/tasks/:number", { params })).status, 204);
  assert.equal(fs.existsSync(path.join(root, "0001_消す")), false);
  assert.equal(store.chats.get(linked.id)?.title, "相談");
  assert.equal(store.chats.get(linked.id)?.task, null);

  const trashed = (await api("GET /api/projects/:projectId/trash", { params: { projectId } })).body;
  const item = trashed.find((i) => i.label === "0001_消す");
  assert.ok(item, "フォルダがゴミ箱にある");
  assert.equal((await api("POST /api/trash/:itemId/restore", { params: { itemId: item.id }, body: {} })).status, 200);
  assert.deepEqual((await board()).pending.map((p) => [p.folder, p.backup]), [["0001_消す", { state: "considering", steps_total: 1, steps_checked: 0 }]]);

  assert.deepEqual(await importFolders("0001_消す"), { imported: [1], failed: [] });
  const back = await detail(1);
  assert.deepEqual([back.task.folder, back.task.state, back.steps.map((s) => s.text), back.chats.length], ["0001_消す", "considering", ["調べる"], 0]);
  assert.equal((await api("POST /api/projects/:projectId/tasks", { params: { projectId }, body: { name: "次" } })).body.task.number, 2);
});

test("同じ番号のフォルダは取り込めない（DB に記録したフォルダが正）。ないフォルダも理由を返し、ほかは取り込む", async () => {
  const { api, projectId, board, importFolders, folder } = setupImports();
  await api("POST /api/projects/:projectId/tasks", { params: { projectId }, body: { name: "設計" } });
  folder("0001_写し");
  folder("0002_新しい");
  const pending = (await board()).pending;
  assert.deepEqual(pending.map((p) => [p.folder, p.duplicate]), [["0001_写し", true], ["0002_新しい", false]]);

  const result = await importFolders("0001_写し", "ない", "0002_新しい");
  assert.deepEqual(result.imported, [2]);
  assert.deepEqual(result.failed.map((f) => f.folder), ["0001_写し", "ない"]);
  assert.match(result.failed[0]?.error ?? "", /同じ番号（0001）のタスクがある/);
  assert.deepEqual((await board()).pending.map((p) => p.folder), ["0001_写し"]);
});

test("名前が番号で始まるチャット（2 つの形・アーカイブしたものも）をつなぎ、名前から番号と印を外す。ほかのタスクにつながるものは触らない", async () => {
  const { api, store, projectId, board, detail, importFolders, folder, chat } = setupImports();
  const other = (await api("POST /api/projects/:projectId/tasks", { params: { projectId }, body: { name: "ほか" } })).body.task.number as number;
  folder("0083_【仕様済】移したもの");
  const spec = chat("0083_【仕様済】移したもの");
  const archived = chat("0083 【仕様済】続き");
  store.chats.archive(archived.id, true);
  const taken = chat("0083_ほかにつないだ");
  await api("POST /api/projects/:projectId/tasks/:number/chats", { params: { projectId, number: other }, body: { chat_id: taken.id } });
  const unrelated = chat("0084_番号の違う");

  const listed = (await board()).pending[0]?.chats;
  assert.deepEqual(listed, [
    { id: spec.id, title: "0083_【仕様済】移したもの", archived: false },
    { id: archived.id, title: "0083 【仕様済】続き", archived: true },
  ]);

  await importFolders("0083_【仕様済】移したもの");
  const d = await detail(83);
  assert.deepEqual(d.chats.map((c) => [c.id, c.title, c.task?.link]).sort(), [
    [spec.id, "移したもの", "direct"],
    [archived.id, "続き", "direct"],
  ].sort());
  assert.deepEqual(
    d.events.flatMap((e) => (e.detail.kind === "chat_linked" ? [e.detail.title] : [])),
    ["移したもの", "続き"],
  );
  assert.deepEqual([store.chats.get(taken.id)?.title, store.chats.get(unrelated.id)?.title], ["0083_ほかにつないだ", "0084_番号の違う"]);
  assert.equal((await detail(other)).chats.some((c) => c.id === taken.id), true);
});
