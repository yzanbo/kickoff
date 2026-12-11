import assert from "node:assert/strict";
import { test } from "vitest";
import { resolveChatTask, type ChatLinkReads, type LinkChat } from "./chatLinks";

/** プロジェクト 1 のタスク 10（フォルダ 0001_設計）・11（0002_実装）と、プロジェクト 2 のタスク 20 */
const TASKS = new Map([
  [10, { project: 1, folder: "0001_設計" }],
  [11, { project: 1, folder: "0002_実装" }],
  [20, { project: 2, folder: "0001_別" }],
]);

/** rows: チャットの ID → task_chats の task_id（null = 引き継ぎを外した印） */
function readsOf(rows: Record<number, number | null> = {}): ChatLinkReads {
  return {
    rowOf: (chatId) => (chatId in rows ? { task_id: rows[chatId] } : undefined),
    projectOf: (taskId) => TASKS.get(taskId)?.project ?? null,
    folderTask: (projectId, folder) => [...TASKS].find(([, t]) => t.project === projectId && t.folder === folder)?.[0] ?? null,
  };
}

const chat = (id: number, patch: Partial<LinkChat> = {}): LinkChat => ({ id, project_id: 1, note_path: null, ...patch });

test("自分の行に task_id があれば直のつながり。null の行はタスクなし（ノートの場所・親より先に見る）", () => {
  assert.deepEqual(resolveChatTask([chat(1)], readsOf({ 1: 10 })), { task_id: 10, link: "direct" });
  assert.deepEqual(resolveChatTask([chat(1, { note_path: "タスク/0002_実装/実装.md" })], readsOf({ 1: 10 })), { task_id: 10, link: "direct" });
  assert.equal(resolveChatTask([chat(2), chat(1)], readsOf({ 2: null, 1: 10 })), null);
  assert.equal(resolveChatTask([chat(1, { note_path: "タスク/0001_設計/設計.md" })], readsOf({ 1: null })), null);
});

test("タスクのフォルダの中のノートのチャットはファイルのつながり（タスク候補・フォルダそのもの・タスクにしていないフォルダは除く）", () => {
  assert.deepEqual(resolveChatTask([chat(1, { note_path: "タスク/0001_設計/設計.md" })], readsOf()), { task_id: 10, link: "file" });
  assert.deepEqual(resolveChatTask([chat(1, { note_path: "タスク/0001_設計/図/全体.md" })], readsOf()), { task_id: 10, link: "file" });
  assert.equal(resolveChatTask([chat(1, { note_path: "タスク/タスク候補/案.md" })], readsOf()), null);
  assert.equal(resolveChatTask([chat(1, { note_path: "タスク/0001_設計" })], readsOf()), null);
  assert.equal(resolveChatTask([chat(1, { note_path: "タスク/0009_取り込み待ち/a.md" })], readsOf()), null);
  assert.equal(resolveChatTask([chat(1, { note_path: "メモ/0001_設計/設計.md" })], readsOf()), null);
});

test("子チャット・孫チャットは、いちばん近い先祖のつながりを引き継ぐ。先祖の null の行で引き継ぎが止まる", () => {
  assert.deepEqual(resolveChatTask([chat(3), chat(2), chat(1)], readsOf({ 1: 10 })), { task_id: 10, link: "inherited" });
  assert.deepEqual(resolveChatTask([chat(3), chat(2), chat(1)], readsOf({ 2: 11, 1: 10 })), { task_id: 11, link: "inherited" });
  assert.equal(resolveChatTask([chat(3), chat(2), chat(1)], readsOf({ 2: null, 1: 10 })), null);
  // 先祖がタスクのフォルダの中のノートのチャットなら、そのタスクを引き継ぐ
  assert.deepEqual(resolveChatTask([chat(2), chat(1, { note_path: "タスク/0002_実装/実装.md" })], readsOf()), { task_id: 11, link: "inherited" });
  assert.equal(resolveChatTask([chat(3), chat(2), chat(1)], readsOf()), null);
});

test("決まった所で読むのをやめる（先祖は要るときだけ引く）", () => {
  const read: number[] = [];
  function* upward(...chain: LinkChat[]) {
    for (const c of chain) {
      read.push(c.id);
      yield c;
    }
  }
  assert.deepEqual(resolveChatTask(upward(chat(3), chat(2), chat(1)), readsOf({ 3: 11 })), { task_id: 11, link: "direct" });
  assert.deepEqual(read, [3]);
  read.length = 0;
  assert.deepEqual(resolveChatTask(upward(chat(3), chat(2), chat(1)), readsOf({ 2: 11 })), { task_id: 11, link: "inherited" });
  assert.deepEqual(read, [3, 2]);
});

test("つながるのは同じプロジェクトのタスクだけ（ほかのプロジェクトの先祖・行のタスクはたどらない）", () => {
  assert.equal(resolveChatTask([chat(2), chat(1, { project_id: 2 })], readsOf({ 1: 20 })), null);
  assert.equal(resolveChatTask([chat(1)], readsOf({ 1: 20 })), null);
  // 消したタスクを指す行はタスクなし
  assert.equal(resolveChatTask([chat(1)], readsOf({ 1: 99 })), null);
  assert.equal(resolveChatTask([], readsOf()), null);
});
