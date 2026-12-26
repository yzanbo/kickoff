// 作業を頼まれたチャットの書き込み（workerEdits.ts）: 新しいチャットで頼んだときの入れ替えは、トランザクションの中でロックを見直し、前のチャットが動いていれば断る。
// ほかのタスクの作業を頼まれたチャットになったら前のタスクから外して知らせ、止まった作業は取り消さない。頼んだのを取り消すときの照らし合わせ（コアを直に組み、ロックはテストが決めた値を返す。
// チャットを作っているあいだに前のチャットが動き出す場面を、API からは決まった順に起こせないため）
import assert from "node:assert/strict";
import path from "node:path";
import { onTestFinished, test } from "vitest";
import type { BusEvent } from "@shared/foundation/contract";
import type { TaskState } from "@shared/chat/chatTask";
import type { TaskLock } from "@shared/tasks/lock";
import type { Log } from "@/foundation/core/kernel";
import { manualClock } from "@/foundation/core/testing/manualClock";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { testStore } from "@/app/core/testing/testStore";
import { createClosingJobs } from "./closing/jobs";
import { createTaskEdits } from "./edits";
import { createTaskService, type TaskNotes } from "./service";
import type { StoppedWorkPlan } from "./stoppedWorkModel";
import { createTaskWorkplaceResolver } from "./workplace";

function setupWorkers() {
  const store = testStore();
  onTestFinished(() => store.close());
  const clock = manualClock(Date.parse("2026-12-01T00:00:00.000Z"));
  const rootDir = tempDir();
  const project = store.projects.create({ name: "p", repo_path: tempDir(), provider: "claude" });
  const events: BusEvent[] = [];
  const notes: TaskNotes = { dirOf: (p) => path.join(rootDir, p.name), create: async () => undefined, move: async () => undefined, trash: async () => "", watch: () => undefined, ensureFolder: async () => undefined };
  const noopLog: Log = { info: () => undefined, warn: () => undefined, error: () => undefined };
  const workplace = createTaskWorkplaceResolver({
    directChatIdsOf: (taskId) => service.links.directChatIdsOf(taskId),
    chatOf: (id) => store.chats.get(id),
    workplaceMoves: (id) => store.events.workplaceMoves(id),
  });
  // ロックはテストが決める（null = ロックしていない）
  const locks = { now: null as TaskLock | null };
  const service = createTaskService({
    db: store.db,
    clock,
    log: noopLog,
    publish: (e) => events.push(e),
    notes,
    chatsOf: () => [],
    chatsChanged: () => undefined,
    importChats: () => new Map(),
    chatMoveOf: () => null,
    implWorkplaceOf: (p, t) => workplace.resolve(p, t),
    locks: { lockOf: () => locks.now, stallOf: () => null, underWorker: () => false, chatLockOf: () => null, busy: () => false, familyOf: () => [], waits: () => false, holdsReservation: () => false, requestWaits: () => false, neverSent: () => false },
    closing: createClosingJobs(() => undefined, clock),
  });
  const cancels: (StoppedWorkPlan | null)[] = [];
  const edits = createTaskEdits(service, clock, { chatTitle: () => null, projectName: () => null, freeFor: () => true, linkedTo: () => true }, { mark: () => undefined, cancel: (plan) => void cancels.push(plan), cancels: () => false, dropWaiting: () => 0 });
  const chat = (title: string) => store.chats.create({ project_id: project.id, provider: "claude", title, status: "completed" });
  /** 実装中のタスク（作業を頼まれたチャット worker） */
  const implementing = (number: number, worker: number | null) =>
    service.tasks.update(service.tasks.insert({ project_id: project.id, number, folder: `000${number}_実装`, state: "implementing" }).id, {
      worker_chat_id: worker,
      worker_chat_at: worker === null ? null : clock.iso(),
    });
  /** その状態のタスクにする（作業を頼まれたチャットはそのまま） */
  const moveTo = (number: number, state: TaskState) => service.tasks.update(service.require(project, number).id, { state });
  const workerOf = (number: number) => service.require(project, number).worker_chat_id;
  const taskEvents = () => events.flatMap((e) => (e.type === "tasks" ? [e.number] : []));
  return { project, edits, locks, cancels, chat, implementing, moveTo, workerOf, taskEvents };
}

test("新しいチャットにする前にロックを見直す: 前のチャットが動き出していれば入れ替えずに断り、止まっていれば入れ替える", async () => {
  const { project, edits, locks, chat, implementing, workerOf } = setupWorkers();
  const before = chat("前");
  const made = chat("新しい");
  implementing(1, before.id);
  const request = edits.reserveRequest(project, 1);
  // 頼む前の確かめ（checkAsk）のあと、チャットを作っているあいだに前のチャットの自動の再開が始まった
  locks.now = { kind: "busy", chat_id: before.id, chat_name: "前", has_queue: false };
  await assert.rejects(edits.setWorker(project, 1, made.id, request), /チャット「前」で AI が作業中です。止めてから頼めます/);
  assert.equal(workerOf(1), before.id);
  locks.now = null;
  await edits.setWorker(project, 1, made.id, request);
  assert.equal(workerOf(1), made.id);
});

test("ほかのタスクの作業を頼まれたら、前のタスクから外して知らせ、止まった作業は取り消さない（新しいチャット・AI の作業の書き込みのどちらでも）", async () => {
  const { project, edits, cancels, chat, implementing, workerOf, taskEvents } = setupWorkers();
  const used = chat("使い回す");
  implementing(1, used.id);
  implementing(2, null);
  implementing(3, null);
  await edits.setWorker(project, 2, used.id, edits.reserveRequest(project, 2));
  assert.deepEqual([workerOf(1), workerOf(2)], [null, used.id]);
  assert.ok(taskEvents().includes(1), "外したタスクも知らせる");
  edits.claimWorker(project, 3, used.id);
  assert.deepEqual([workerOf(2), workerOf(3)], [null, used.id]);
  // 取り消しを決めたのは、頼まれたタスクの前のチャットについてだけ（どちらも前は空なので、取り消すものはない）
  assert.ok(cancels.every((plan) => plan === null));
});

test("状態を指定して作業を頼まれたチャットにする（only）: その状態のときだけ替え、ほかの状態なら青でも何も書かず、知らせも取り消しもしない", () => {
  const { project, edits, cancels, chat, implementing, moveTo, workerOf, taskEvents } = setupWorkers();
  const before = chat("前");
  const next = chat("次");
  implementing(1, before.id);
  assert.equal(edits.claimWorker(project, 1, next.id, "design_writing"), "left");
  moveTo(1, "design_checking");
  assert.equal(edits.claimWorker(project, 1, next.id, "design_writing"), "left");
  assert.deepEqual([workerOf(1), taskEvents(), cancels], [before.id, [], []]);

  moveTo(1, "design_writing");
  assert.equal(edits.claimWorker(project, 1, next.id, "design_writing"), "claimed");
  assert.deepEqual([workerOf(1), taskEvents()], [next.id, [1]]);
});

test("頼んだのを取り消す（rollbackStartMove）: 移していない［続ける］でも、ほかのチャットに頼み直したあとなら何も変えない。頼んだままなら前のチャットへ戻す", async () => {
  const { project, edits, chat, implementing, workerOf } = setupWorkers();
  const [before, first, second] = ["前", "1 つめ", "2 つめ"].map(chat);
  implementing(1, before.id);
  const old = edits.startMove(project, 1, "continue", "user", { chatId: first.id });
  const now = edits.startMove(project, 1, "continue", "user", { chatId: second.id });
  await edits.rollbackStartMove(project, 1, old.undo);
  assert.equal(workerOf(1), second.id);
  await edits.rollbackStartMove(project, 1, now.undo);
  assert.equal(workerOf(1), first.id);
  // もう戻したものを、もう一度戻しても変わらない
  await edits.rollbackStartMove(project, 1, now.undo);
  assert.equal(workerOf(1), first.id);
});

test("頼んだのを取り消す: 戻すチャットが、その間にほかのタスクの作業を頼まれていれば、空にする（そのタスクからは外さない）", async () => {
  const { project, edits, chat, implementing, workerOf } = setupWorkers();
  const [before, next] = ["前", "次"].map(chat);
  implementing(1, before.id);
  implementing(2, null);
  const { undo } = edits.startMove(project, 1, "continue", "user", { chatId: next.id });
  edits.claimWorker(project, 2, before.id);
  await edits.rollbackStartMove(project, 1, undo);
  assert.deepEqual([workerOf(1), workerOf(2)], [null, before.id]);
});
