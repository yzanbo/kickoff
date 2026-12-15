import assert from "node:assert/strict";
import { test } from "vitest";
import type { ChatTask, TaskState } from "@shared/chat/chatTask";
import type { Chat } from "@shared/chat/types";
import { approvalIndex } from "@shared/chat/stateCounts";
import { makeChat } from "@shared/chat/testing";
import { chatHead, draftHead } from "./bucketHeads";
import { bucketChats, newChatPlaceOf, type BucketTask, type ChatBucket } from "./buckets";

// タスク別・タスクの状態で分ける（チャットに添えたタスク Chat.task で決める）
const task = (number: number, state: TaskState, at = "2026-12-01T00:00:00Z"): BucketTask => ({ number, name: `t${number}`, state, state_changed_at: at });
const chat = (id: number, linked: BucketTask | null, patch: Partial<Chat> = {}) =>
  makeChat(id, { active_at: `2026-11-${String(id).padStart(2, "0")}T00:00:00Z`, task: linked && ({ ...linked, link: "direct" } satisfies ChatTask), ...patch });
const pending = approvalIndex([]);
const shape = (list: ChatBucket[]) => list.map((b) => [b.key, b.chats.map((c) => c.id)]);

const running = task(70, "running");
const ready = task(63, "ready");
const considering = task(80, "considering");
const doneOld = task(10, "done", "2026-11-01T00:00:00Z");
const doneNew = task(20, "done", "2026-12-05T00:00:00Z");
const cancelled = task(30, "cancelled");

test("タスク別: タスクの一覧と同じ並び（流れの順。完了は新しい順）で、タスクなしはいちばん下。下書きはタスクなし", () => {
  const chats = [chat(1, null), chat(2, doneOld), chat(3, ready), chat(4, cancelled), chat(5, running), chat(6, doneNew), chat(7, ready)];
  const list = bucketChats(chats, { pending, by: "task", project: 1, drafts: [{ projectId: 1 }] });
  assert.deepEqual(shape(list), [["p1/t:63", [7, 3]], ["p1/t:70", [5]], ["p1/t:20", [6]], ["p1/t:10", [2]], ["p1/t:30", [4]], ["p1/t:none", [1]]]);
  assert.equal(list[0].label, "0063 t63");
  assert.deepEqual(list[0].task, ready);
  assert.equal(list.at(-1)?.label, "タスクなし");
  assert.equal(list.at(-1)?.drafts.length, 1);
});

test("タスク別: keepEmpty なら、チャットのないタスクとタスクなしも出す（完了・取消のタスクはチャットのあるときだけ）", () => {
  const tasksOf = (id: number) => (id === 1 ? [running, ready, considering, doneNew, cancelled] : undefined);
  const list = bucketChats([chat(1, doneOld)], { pending, by: "task", project: 1, tasksOf, keepEmpty: true });
  assert.deepEqual(
    list.map((b) => b.key),
    ["p1/t:80", "p1/t:63", "p1/t:70", "p1/t:10", "p1/t:none"],
  );
  // 一覧をまだ読んでいなければ、チャットのあるタスクとタスクなしだけ
  assert.deepEqual(
    bucketChats([chat(1, ready)], { pending, by: "task", project: 1, tasksOf: () => undefined, keepEmpty: true }).map((b) => b.key),
    ["p1/t:63", "p1/t:none"],
  );
});

test("タスク別 × 状態順・アーカイブ済み: 中の階層のキーは親につなぎ、アーカイブ済みはタスクごと", () => {
  const chats = [chat(1, ready, { status: "running" }), chat(2, ready), chat(3, ready, { archived_at: "x" }), chat(4, null, { archived_at: "x" })];
  const list = bucketChats(chats, { pending, by: ["task", "status"], project: 1, pinned: "nested", archived: "perBucket" });
  assert.deepEqual(shape(list), [["p1/t:63", [2, 1]], ["p1/t:none", []]]);
  assert.deepEqual(shape(list[0].children ?? []), [["p1/t:63/status:running", [1]], ["p1/t:63/status:read", [2]]]);
  assert.deepEqual(list[0].archived?.chats.map((c) => c.id), [3]);
  assert.deepEqual(list[1].archived?.chats.map((c) => c.id), [4]);
});

test("タスクの状態: 流れの順（8 つの状態 → タスクなし）。keepEmpty ならすべての列、プロジェクトにまたがって分ける", () => {
  const chats = [chat(1, null), chat(2, doneOld), chat(3, ready, { project_id: 2 }), chat(4, considering), chat(5, cancelled)];
  const list = bucketChats(chats, { pending, by: "taskState", keepEmpty: (h) => h.kind === "taskState" });
  assert.deepEqual(shape(list), [
    ["ts:considering", [4]],
    ["ts:ready", [3]],
    ["ts:running", []],
    ["ts:review_waiting", []],
    ["ts:reviewing", []],
    ["ts:confirming", []],
    ["ts:review_fixing", []],
    ["ts:done", [2]],
    ["ts:cancelled", [5]],
    ["ts:none", [1]],
  ]);
  assert.deepEqual(
    list.map((b) => b.label),
    ["検討中", "実行待ち", "実装中", "レビュー待ち", "レビュー中", "確認待ち", "レビュー指摘修正中", "完了", "取消", "タスクなし"],
  );
  // プロジェクトの中で分けるときは、プロジェクトの下のキー。下書きは入れない
  const inProject = bucketChats([chat(1, running)], { pending, by: "taskState", project: 1, drafts: [{ projectId: 1 }] });
  assert.deepEqual(shape(inProject), [["p1/ts:running", [1]]]);
  assert.equal(draftHead({ projectId: 1 }, "taskState", { pending }), undefined);
});

test("タスクのまとまり: タブと同じ決め方（chatHead）。タスク・タスクなしでは新しいチャットを始めない", () => {
  const head = chatHead(chat(1, ready), "task", { pending });
  assert.equal(head?.key, "p1/t:63");
  assert.equal(chatHead(chat(2, null), "task", { pending })?.key, "p1/t:none");
  assert.equal(chatHead(chat(3, ready, { pinned: true }), "task", { pending }, { pinned: true })?.kind, "pinned");
  assert.equal(newChatPlaceOf(head!), null);
  assert.equal(newChatPlaceOf(chatHead(chat(2, null), "task", { pending })!), null);
});
