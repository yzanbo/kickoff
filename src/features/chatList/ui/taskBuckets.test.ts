import assert from "node:assert/strict";
import { test } from "vitest";
import type { ChatTask, TaskState } from "@shared/chat/chatTask";
import type { Chat } from "@shared/chat/types";
import { approvalIndex } from "@shared/chat/stateCounts";
import { makeChat } from "@shared/chat/testing";
import { opensByDefault } from "./bucketFoldModel";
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

test("タスク別: タスクの一覧と同じ並び（流れの順。完了は新しい順）で、タスクなしはいちばん下。タスクにつながない下書きはタスクなし", () => {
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

test("タスク別: タスクから始めた下書きは、チャットのないタスクでも、そのタスクのまとまりに入れる（名前と状態は一覧の、いまのもの）", () => {
  const drafts = [{ projectId: 1, task: { number: 63, name: "t63" } }, { projectId: 1, task: { number: 80, name: "始めたときの名前" } }, { projectId: 1, task: { number: 20, name: "t20" } }, { projectId: 1 }];
  const list = bucketChats([chat(1, implWaiting), chat(2, null)], { pending, by: "task", project: 1, tasksOf: () => [specWriting, implWaiting, implementing, doneNew], drafts });
  assert.deepEqual(
    list.map((b) => [b.key, b.chats.map((c) => c.id), b.drafts.map((d) => drafts.indexOf(d))]),
    [["p1/t:80", [], [1]], ["p1/t:63", [1], [0]], ["p1/t:20", [], [2]], ["p1/t:none", [2], [3]]],
  );
  assert.equal(list[0].label, "0080 t80");
  // 完了・取消のタスクのまとまりは、チャットのあるときと同じく初めは閉じる
  assert.deepEqual(list.map(opensByDefault), [true, true, false, true]);
});

test("タスク別: タスクから始めた下書きは、一覧が届くまでも覚えた番号と名前のまとまりに入れ、一覧にもうない（消した）タスクのものはタスクなし", () => {
  const drafts = [{ projectId: 1, task: { number: 5, name: "始めたタスク" } }];
  const withList = (tasks: BucketTask[] | undefined) => bucketChats([chat(1, doneOld), chat(2, null)], { pending, by: "task", project: 1, tasksOf: () => tasks, drafts });
  const places = (list: ChatBucket[]) => list.map((b) => [b.key, b.drafts.length]);
  const loading = withList(undefined);
  // 状態はまだ分からないので、状態の分かるタスクの後ろに置き、開いておく
  assert.deepEqual(places(loading), [["p1/t:10", 0], ["p1/t:5", 1], ["p1/t:none", 0]]);
  assert.deepEqual([loading[1].label, loading[1].title, loading[1].task, opensByDefault(loading[1])], ["0005 始めたタスク", "タスク: 0005 始めたタスク", { number: 5, name: "始めたタスク", state: null }, true]);
  assert.deepEqual(places(withList([task(5, "implementing"), doneOld])), [["p1/t:5", 1], ["p1/t:10", 0], ["p1/t:none", 0]]);
  assert.deepEqual(places(withList([doneOld])), [["p1/t:10", 0], ["p1/t:none", 1]]);
});

test("タスク別 × 状態順・アーカイブ済み: 中の階層のキーは親につなぎ、アーカイブ済みはタスクごと", () => {
  const chats = [chat(1, implWaiting, { status: "running" }), chat(2, implWaiting), chat(3, implWaiting, { archived_at: "x" }), chat(4, null, { archived_at: "x" })];
  const list = bucketChats(chats, { pending, by: ["task", "status"], project: 1, pinned: "nested", archived: "perBucket" });
  assert.deepEqual(shape(list), [["p1/t:63", [2, 1]], ["p1/t:none", []]]);
  assert.deepEqual(shape(list[0].children ?? []), [["p1/t:63/status:running", [1]], ["p1/t:63/status:read", [2]]]);
  assert.deepEqual(list[0].archived?.chats.map((c) => c.id), [3]);
  assert.deepEqual(list[1].archived?.chats.map((c) => c.id), [4]);
});

test("タスクの状態: 大グループの列を流れの順に並べ、タスクなしは最後。細かい状態はまとめ、プロジェクトにまたがって分ける", () => {
  const reviewChecking = task(90, "impl_review_checking");
  const specFixing = task(91, "spec_review_fixing");
  // 出てきた順（タスクなし → 完了 → 実装 → 仕様 → 取消 → …）でなく、大グループの流れの順に並ぶ
  const chats = [chat(1, null), chat(2, doneOld), chat(3, implWaiting, { project_id: 2 }), chat(4, specWriting), chat(5, cancelled), chat(6, implementing), chat(7, reviewChecking), chat(8, specFixing)];
  const list = bucketChats(chats, { pending, by: "taskState" });
  assert.deepEqual(shape(list), [
    ["phase:spec", [8, 4]],
    ["phase:impl", [6, 3]],
    ["phase:review", [7]],
    ["phase:done", [2]],
    ["phase:cancelled", [5]],
    ["phase:none", [1]],
  ]);
  assert.deepEqual(
    list.map((b) => b.label),
    ["仕様", "実装", "レビュー", "完了", "取消", "タスクなし"],
  );
  assert.deepEqual(
    list.map((b) => [b.kind, b.taskPhase]),
    [
      ["taskPhase", "spec"],
      ["taskPhase", "impl"],
      ["taskPhase", "review"],
      ["taskPhase", "done"],
      ["taskPhase", "cancelled"],
      ["taskPhase", null],
    ],
  );
});

test("タスクの状態: keepEmpty なら、チャットのない大グループの列も全部出す。プロジェクト・レーンの中では親のキーにつなぐ", () => {
  const keepEmpty = (h: { kind: string }) => h.kind === "taskPhase";
  assert.deepEqual(
    bucketChats([], { pending, by: "taskState", keepEmpty }).map((b) => b.key),
    ["phase:spec", "phase:design", "phase:impl", "phase:review", "phase:done_checking", "phase:done", "phase:cancelled", "phase:none"],
  );
  // プロジェクトの中で分けるときは、プロジェクトの下のキー
  const inProject = bucketChats([chat(1, implementing)], { pending, by: "taskState", project: 1, drafts: [{ projectId: 1 }] });
  assert.deepEqual(shape(inProject), [["p1/phase:impl", [1]], ["p1/phase:none", []]]);
  // タスクのレーンの中の列
  const lanes = bucketChats([chat(1, implementing), chat(2, null)], { pending, by: ["task", "taskState"], project: 1 });
  assert.deepEqual(
    lanes.map((lane) => shape(lane.children ?? [])),
    [[["p1/t:70/phase:impl", [1]]], [["p1/t:none/phase:none", [2]]]],
  );
});

test("タスクの状態: 下書きは、つなぐタスクの状態の見出しに入る（つながない・一覧がまだ届かない・もうないタスクなら、タスクなし）", () => {
  const keyOf = (number: number | undefined, tasks: BucketTask[] | undefined) =>
    draftHead({ projectId: 1, task: number === undefined ? undefined : { number, name: `t${number}` } }, "taskState", { pending, tasksOf: () => tasks }, 1)?.key;
  assert.equal(keyOf(63, [implWaiting]), "p1/phase:impl");
  assert.equal(keyOf(undefined, [implWaiting]), "p1/phase:none");
  assert.equal(keyOf(63, undefined), "p1/phase:none");
  assert.equal(keyOf(63, []), "p1/phase:none");
});

test("タスクの状態: 中の先頭に入れる固定（nested）は、それぞれの見出しの中に残る（状態で分けるときは外へ抜き出す）", () => {
  const pinned = chat(1, implWaiting, { pinned: true });
  assert.equal(chatHead(pinned, "taskState", { pending }, { pinned: "nested", project: 1 })?.key, "p1/phase:impl");
  assert.equal(chatHead(pinned, "status", { pending }, { pinned: "nested", project: 1 })?.kind, "pinned");
  assert.equal(chatHead(pinned, "taskState", { pending }, { pinned: true, project: 1 })?.kind, "pinned");
});

test("タスクのまとまり: タブと同じ決め方（chatHead）。タスク・タスクなしでは新しいチャットを始めない", () => {
  const head = chatHead(chat(1, implWaiting), "task", { pending });
  assert.equal(head?.key, "p1/t:63");
  assert.equal(chatHead(chat(2, null), "task", { pending })?.key, "p1/t:none");
  assert.equal(chatHead(chat(3, implWaiting, { pinned: true }), "task", { pending }, { pinned: true })?.kind, "pinned");
  assert.equal(newChatPlaceOf(head!), null);
  assert.equal(newChatPlaceOf(chatHead(chat(2, null), "task", { pending })!), null);
});

test("タスクのまとまりは完了待ちを写す（チャットに添えたタスクからも、一覧の行からも。待ちを知らない本体のタスクには項目を足さない）", () => {
  const waits = [{ number: 63, name: "t63", state: "impl_waiting" as const, reason: "先に入る変更と重なる" }];
  const waiting: BucketTask = { ...specWriting, waits };
  const fromChat = bucketChats([chat(1, waiting), chat(2, implementing)], { pending, by: "task", project: 1 });
  assert.deepEqual(fromChat.find((b) => b.task?.number === 80)?.task?.waits, waits);
  assert.equal("waits" in (fromChat.find((b) => b.task?.number === 70)?.task ?? {}), false);
  const fromList = bucketChats([], { pending, by: "task", project: 1, tasksOf: () => [waiting], keepEmpty: true });
  assert.deepEqual(fromList[0].task?.waits, waits);
});
