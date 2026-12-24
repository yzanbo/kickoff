// ロックと片付けの知らせの見張り（lockWatch.ts）: 知らせの来たチャットに関わるタスクだけを求め直すこと。bus と店は偽物で、求めたタスクを数える
import assert from "node:assert/strict";
import { onTestFinished, test } from "vitest";
import { makeChat, makeChatTask } from "@shared/chat/testing";
import type { BusEvent } from "@shared/foundation/contract";
import type { TaskRow } from "./db/tasks";
import { watchTaskLocks, type TaskGlance } from "./lockWatch";

const AT = "2026-12-01T00:00:00.000Z";

const rowOf = (id: number, patch: Partial<TaskRow> = {}): TaskRow => ({
  id,
  project_id: 1,
  number: id,
  folder: `000${id}_見張り`,
  state: "implementing",
  cancel_reason: null,
  impl_workplace_kind: null,
  impl_worktree_path: null,
  state_changed_at: AT,
  worker_chat_id: null,
  worker_chat_at: null,
  last_request_number: 0,
  request_number: null,
  cleanup_notice_at: null,
  cleanup_notice_chat_id: null,
  waits_ended_at: null,
  created_at: AT,
  updated_at: AT,
  ...patch,
});

/** 回答待ちが済んだ知らせ（見張りはチャットの ID だけを見る） */
const answered = (chatId: number): BusEvent => ({ type: "approval_resolved", id: `a${chatId}`, chat_id: chatId });

/**
 * 見張りを組む（rows = 見張るタスク・looks = タスクの ID ごとの様子と見たチャット）。glanced = 様子を求めたタスクの ID（呼んだ順）、
 * published = 出した tasks の「プロジェクト:番号」。emit は知らせを流し、まとめて求めるところまで待つ
 */
function watcher(rows: { list: TaskRow[] }, looks: Map<number, TaskGlance>) {
  const listeners = new Set<(e: BusEvent) => void>();
  const glanced: number[] = [];
  const published: string[] = [];
  const send = (e: BusEvent) => {
    for (const fn of listeners) fn(e);
  };
  const stop = watchTaskLocks({
    subscribe: (fn) => {
      listeners.add(fn);
      return () => void listeners.delete(fn);
    },
    publish: (e) => {
      if (e.type === "tasks") published.push(`${e.project_id}:${e.number}`);
      send(e);
    },
    watchedRows: () => rows.list,
    glanceOf: (row) => {
      glanced.push(row.id);
      return looks.get(row.id) ?? { glance: null, chats: [] };
    },
    log: { warn: () => undefined },
  });
  onTestFinished(stop);
  const emit = async (e: BusEvent) => {
    send(e);
    // 見張りはマイクロタスクでまとめて求めるので、その後ろまで待つ
    await new Promise<void>((resolve) => queueMicrotask(resolve));
  };
  const reset = () => {
    glanced.length = 0;
    published.length = 0;
  };
  return { glanced, published, emit, reset };
}

test("見張り: 初めは全部を求め、あとは見たチャット（作業を頼まれたチャットと子孫など）の知らせが来たタスクだけ求め直し、様子が変われば tasks を出す", async () => {
  const looks = new Map<number, TaskGlance>([
    [1, { glance: null, chats: [7, 70] }],
    [2, { glance: null, chats: [8] }],
  ]);
  const w = watcher({ list: [rowOf(1, { worker_chat_id: 7 }), rowOf(2, { worker_chat_id: 8 })] }, looks);
  await w.emit(answered(99));
  assert.deepEqual(w.glanced, [1, 2]);
  assert.deepEqual(w.published, []);
  w.reset();
  // 関係のないチャットの知らせでは、どのタスクも求め直さない
  await w.emit(answered(99));
  await w.emit({ type: "chat_deleted", id: 99, project_id: 1 });
  assert.deepEqual(w.glanced, []);
  // 子孫（70）が回答待ちになった: そのタスクだけ求め直し、様子が変わったので出す
  looks.set(1, { glance: { lock: "answer_waiting" }, chats: [7, 70] });
  await w.emit(answered(70));
  assert.deepEqual(w.glanced, [1]);
  assert.deepEqual(w.published, ["1:1"]);
  w.reset();
  // 作業を頼まれたチャットを消した: そのタスクだけ。様子が同じなら出さない
  await w.emit({ type: "chat_deleted", id: 8, project_id: 1 });
  assert.deepEqual(w.glanced, [2]);
  assert.deepEqual(w.published, []);
});

test("見張り: chat の知らせは、見たチャットの子になったチャット（親で）と、タスクにつながったチャット（フォルダの中のノートのチャットなど）でも求め直す", async () => {
  const looks = new Map<number, TaskGlance>([[1, { glance: null, chats: [7] }]]);
  const w = watcher({ list: [rowOf(1, { worker_chat_id: 7 }), rowOf(2, { state: "done", cleanup_notice_at: AT })] }, looks);
  await w.emit(answered(99));
  w.reset();
  await w.emit({ type: "chat", chat: makeChat(50, { parent_chat_id: 7 }) });
  assert.deepEqual(w.glanced, [1]);
  w.reset();
  await w.emit({ type: "chat", chat: makeChat(51, { task: makeChatTask(2, "file") }) });
  assert.deepEqual(w.glanced, [2]);
  w.reset();
  // ほかのプロジェクトの同じ番号のタスクにつながったチャット・どのタスクにもつながらないチャットでは求め直さない
  await w.emit({ type: "chat", chat: makeChat(52, { project_id: 2, task: makeChatTask(2) }) });
  await w.emit({ type: "chat", chat: makeChat(53) });
  assert.deepEqual(w.glanced, []);
});

test("見張り: 行が変わったタスクと tasks の知らせが出たタスクは求め直し（tasks の知らせのタスクは出し直さない）、見張りから外れたタスクは様子があれば出す", async () => {
  const rows = { list: [rowOf(1, { worker_chat_id: 7 })] };
  const looks = new Map<number, TaskGlance>([[1, { glance: { lock: "busy" }, chats: [7] }]]);
  const w = watcher(rows, looks);
  await w.emit(answered(99));
  assert.deepEqual(w.published, ["1:1"]);
  w.reset();
  // 状態が変わった（知らせのチャットは関係がなくても、行が変わったので求め直す）
  rows.list = [rowOf(1, { worker_chat_id: 7, state: "impl_review_waiting" })];
  looks.set(1, { glance: null, chats: [7] });
  await w.emit(answered(99));
  assert.deepEqual([w.glanced, w.published], [[1], ["1:1"]]);
  w.reset();
  // tasks の知らせ: 画面が取り直すので、求め直して覚えだけ合わせる
  looks.set(1, { glance: { lock: "queued" }, chats: [7] });
  await w.emit({ type: "tasks", project_id: 1, number: 1 });
  assert.deepEqual([w.glanced, w.published], [[1], []]);
  // 見張りから外れた（作業を頼まれたチャットが空になった）: 知らせた様子があったので出す
  rows.list = [];
  await w.emit(answered(99));
  assert.deepEqual(w.published, ["1:1"]);
});
