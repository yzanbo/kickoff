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

const chat = (id: number, patch: Partial<LinkChat> = {}): LinkChat => ({ id, project_id: 1, note_path: null, parent_chat_id: null, ...patch });
/** 自分・親・親の親…の並び（それぞれの親は次のもの。いちばん後ろが親のないチャット） */
const line = (...chats: LinkChat[]): LinkChat[] => chats.map((c, i) => ({ ...c, parent_chat_id: chats[i + 1]?.id ?? null }));

test("親のないチャットは、自分の行（task_id があれば直のつながり。null の行はタスクなし）をノートの場所より先に見る", () => {
  assert.deepEqual(resolveChatTask([chat(1)], readsOf({ 1: 10 })), { task_id: 10, link: "direct" });
  assert.deepEqual(resolveChatTask([chat(1, { note_path: "_tasks/0002_実装/実装.md" })], readsOf({ 1: 10 })), { task_id: 10, link: "direct" });
  assert.equal(resolveChatTask([chat(1)], readsOf({ 1: null })), null);
  assert.equal(resolveChatTask([chat(1, { note_path: "_tasks/0001_設計/設計.md" })], readsOf({ 1: null })), null);
});

test("タスクのフォルダの中のノートのチャットはファイルのつながり（タスク候補・フォルダそのもの・番号のないフォルダは除く）", () => {
  assert.deepEqual(resolveChatTask([chat(1, { note_path: "_tasks/0001_設計/設計.md" })], readsOf()), { task_id: 10, link: "file" });
  assert.deepEqual(resolveChatTask([chat(1, { note_path: "_tasks/0001_設計/図/全体.md" })], readsOf()), { task_id: 10, link: "file" });
  assert.equal(resolveChatTask([chat(1, { note_path: "_tasks/_candidates/案.md" })], readsOf()), null);
  assert.equal(resolveChatTask([chat(1, { note_path: "_tasks/0001_設計" })], readsOf()), null);
  assert.equal(resolveChatTask([chat(1, { note_path: "_tasks/0009_取り込み待ち/a.md" })], readsOf()), null);
  assert.equal(resolveChatTask([chat(1, { note_path: "メモ/0001_設計/設計.md" })], readsOf()), null);
});

test("子チャット・孫チャットは、家系のいちばん上の親チャットのつながりに従う（自分と途中の先祖の行・ノートは見ない）", () => {
  assert.deepEqual(resolveChatTask(line(chat(3), chat(2), chat(1)), readsOf({ 1: 10 })), { task_id: 10, link: "inherited" });
  assert.equal(resolveChatTask(line(chat(3), chat(2), chat(1)), readsOf()), null);
  assert.equal(resolveChatTask(line(chat(3), chat(2), chat(1)), readsOf({ 1: null })), null);
  // 子チャット・途中の先祖に行が残っていても、親と違うタスクにしない（null の行でも外れない）
  assert.deepEqual(resolveChatTask(line(chat(3), chat(2), chat(1)), readsOf({ 3: 11, 2: null, 1: 10 })), { task_id: 10, link: "inherited" });
  assert.equal(resolveChatTask(line(chat(3), chat(2), chat(1)), readsOf({ 3: 11, 2: 11 })), null);
  // いちばん上がタスクのフォルダの中のノートのチャットなら、そのタスク。子チャットのノートは見ない
  assert.deepEqual(resolveChatTask(line(chat(2), chat(1, { note_path: "_tasks/0002_実装/実装.md" })), readsOf({ 2: 10 })), { task_id: 11, link: "inherited" });
  assert.equal(resolveChatTask(line(chat(2, { note_path: "_tasks/0001_設計/設計.md" }), chat(1)), readsOf()), null);
  // いちばん上までたどれない（親が見つからない）ならタスクなし
  assert.equal(resolveChatTask([chat(2, { parent_chat_id: 1 })], readsOf({ 2: 10 })), null);
});

test("いちばん上の親チャットまで読んで決める（親のないチャットは自分だけ）", () => {
  const read: number[] = [];
  function* upward(...chain: LinkChat[]) {
    for (const c of chain) {
      read.push(c.id);
      yield c;
    }
  }
  assert.deepEqual(resolveChatTask(upward(chat(3)), readsOf({ 3: 11 })), { task_id: 11, link: "direct" });
  assert.deepEqual(read, [3]);
  read.length = 0;
  assert.deepEqual(resolveChatTask(upward(...line(chat(3), chat(2), chat(1))), readsOf({ 2: 11, 1: 10 })), { task_id: 10, link: "inherited" });
  assert.deepEqual(read, [3, 2, 1]);
});

test("つながるのは同じプロジェクトのタスクだけ（ほかのプロジェクトの先祖・行のタスクはたどらない）", () => {
  assert.equal(resolveChatTask(line(chat(2), chat(1, { project_id: 2 })), readsOf({ 1: 20 })), null);
  assert.equal(resolveChatTask([chat(1)], readsOf({ 1: 20 })), null);
  // 消したタスクを指す行はタスクなし
  assert.equal(resolveChatTask([chat(1)], readsOf({ 1: 99 })), null);
  assert.equal(resolveChatTask([], readsOf()), null);
});
