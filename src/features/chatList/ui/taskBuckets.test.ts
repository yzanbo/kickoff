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

const implementing = task(70, "implementing");
const implWaiting = task(63, "impl_waiting");
const specWriting = task(80, "spec_writing");
const doneOld = task(10, "done", "2026-11-01T00:00:00Z");
const doneNew = task(20, "done", "2026-12-05T00:00:00Z");
const cancelled = task(30, "cancelled");

test("タスク別: タスクの一覧と同じ並び（流れの順。完了は新しい順）で、タスクなしはいちばん下。下書きはタスクなし", () => {
  const chats = [chat(1, null), chat(2, doneOld), chat(3, implWaiting), chat(4, cancelled), chat(5, implementing), chat(6, doneNew), chat(7, implWaiting)];
  const list = bucketChats(chats, { pending, by: "task", project: 1, drafts: [{ projectId: 1 }] });
  assert.deepEqual(shape(list), [["p1/t:63", [7, 3]], ["p1/t:70", [5]], ["p1/t:20", [6]], ["p1/t:10", [2]], ["p1/t:30", [4]], ["p1/t:none", [1]]]);
  assert.equal(list[0].label, "0063 t63");
  assert.deepEqual(list[0].task, implWaiting);
  assert.equal(list.at(-1)?.label, "タスクなし");
  assert.equal(list.at(-1)?.drafts.length, 1);
});

test("タスク別: keepEmpty なら、チャットのないタスクとタスクなしも出す（完了・取消のタスクはチャットのあるときだけ）", () => {
  const tasksOf = (id: number) => (id === 1 ? [implementing, implWaiting, specWriting, doneNew, cancelled] : undefined);
  const list = bucketChats([chat(1, doneOld)], { pending, by: "task", project: 1, tasksOf, keepEmpty: true });
  assert.deepEqual(
    list.map((b) => b.key),
    ["p1/t:80", "p1/t:63", "p1/t:70", "p1/t:10", "p1/t:none"],
  );
  // 一覧をまだ読んでいなければ、チャットのあるタスクとタスクなしだけ
  assert.deepEqual(
    bucketChats([chat(1, implWaiting)], { pending, by: "task", project: 1, tasksOf: () => undefined, keepEmpty: true }).map((b) => b.key),
    ["p1/t:63", "p1/t:none"],
  );
});

test("タスク別 × 状態順・アーカイブ済み: 中の階層のキーは親につなぎ、アーカイブ済みはタスクごと", () => {
  const chats = [chat(1, implWaiting, { status: "running" }), chat(2, implWaiting), chat(3, implWaiting, { archived_at: "x" }), chat(4, null, { archived_at: "x" })];
  const list = bucketChats(chats, { pending, by: ["task", "status"], project: 1, pinned: "nested", archived: "perBucket" });
  assert.deepEqual(shape(list), [["p1/t:63", [2, 1]], ["p1/t:none", []]]);
  assert.deepEqual(shape(list[0].children ?? []), [["p1/t:63/status:running", [1]], ["p1/t:63/status:read", [2]]]);
  assert.deepEqual(list[0].archived?.chats.map((c) => c.id), [3]);
  assert.deepEqual(list[1].archived?.chats.map((c) => c.id), [4]);
});

test("タスクの状態: 流れの順（16 の状態 → タスクなし）。keepEmpty ならすべての列、プロジェクトにまたがって分ける", () => {
  const chats = [chat(1, null), chat(2, doneOld), chat(3, implWaiting, { project_id: 2 }), chat(4, specWriting), chat(5, cancelled)];
  const list = bucketChats(chats, { pending, by: "taskState", keepEmpty: (h) => h.kind === "taskState" });
  assert.deepEqual(shape(list), [
    ["ts:spec_writing", [4]],
    ["ts:spec_reviewing", []],
    ["ts:spec_review_checking", []],
    ["ts:spec_review_fixing", []],
    ["ts:spec_review_fixed", []],
    ["ts:impl_waiting", [3]],
    ["ts:impl_step_writing", []],
    ["ts:implementing", []],
    ["ts:impl_review_waiting", []],
    ["ts:impl_reviewing", []],
    ["ts:impl_review_checking", []],
    ["ts:impl_review_fix_step_writing", []],
    ["ts:impl_review_fixing", []],
    ["ts:impl_review_fixed", []],
    ["ts:done", [2]],
    ["ts:cancelled", [5]],
    ["ts:none", [1]],
  ]);
  assert.deepEqual(
    list.map((b) => b.label),
    [
      "仕様作成",
      "仕様レビュー中",
      "仕様レビュー確認",
      "仕様レビュー修正中",
      "仕様レビュー修正済み",
      "実装待ち",
      "実装ステップ作成",
      "実装中",
      "実装後レビュー待ち",
      "実装後レビュー中",
      "実装後レビュー確認",
      "実装後レビュー修正ステップ作成",
      "実装後レビュー修正中",
      "実装後レビュー修正済み",
      "完了",
      "取消",
      "タスクなし",
    ],
  );
  // プロジェクトの中で分けるときは、プロジェクトの下のキー。下書きは入れない
  const inProject = bucketChats([chat(1, implementing)], { pending, by: "taskState", project: 1, drafts: [{ projectId: 1 }] });
  assert.deepEqual(shape(inProject), [["p1/ts:implementing", [1]]]);
  assert.equal(draftHead({ projectId: 1 }, "taskState", { pending }), undefined);
});

test("タスクのまとまり: タブと同じ決め方（chatHead）。タスク・タスクなしでは新しいチャットを始めない", () => {
  const head = chatHead(chat(1, implWaiting), "task", { pending });
  assert.equal(head?.key, "p1/t:63");
  assert.equal(chatHead(chat(2, null), "task", { pending })?.key, "p1/t:none");
  assert.equal(chatHead(chat(3, implWaiting, { pinned: true }), "task", { pending }, { pinned: true })?.kind, "pinned");
  assert.equal(newChatPlaceOf(head!), null);
  assert.equal(newChatPlaceOf(chatHead(chat(2, null), "task", { pending })!), null);
});
