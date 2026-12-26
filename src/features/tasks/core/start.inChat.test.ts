// いまあるチャットで頼む道（直すボタンの fixInChat・実装後レビューを頼む reviewInChat・ほかのボタンの startInChat）は送る前に状態を移し、作業を頼まれたチャットを
// 決めるので、送れなかったら移す前の状態・記録・実装の作業場所・作業を頼まれたチャット・控えへ戻す。直すボタンは、直す範囲の ☑ が 0 件なら移さずに断る
// （コアを直に組み、送るのを失敗させる。ロックはここでは見ない）
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { onTestFinished, test } from "vitest";
import type { TaskState } from "@shared/chat/chatTask";
import type { BusEvent } from "@shared/foundation/contract";
import { NO_FIX_CHECKS } from "@shared/tasks/findings";
import type { TaskDetail } from "@shared/tasks/types";
import type { Log } from "@/foundation/core/kernel";
import { Conflict } from "@/foundation/core/errors";
import { manualClock } from "@/foundation/core/testing/manualClock";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { testStore } from "@/app/core/testing/testStore";
import { createClosingJobs } from "./closing/jobs";
import { createTaskEdits } from "./edits";
import { createTaskService, type TaskNotes } from "./service";
import { createTaskStart, type TaskStartDeps } from "./start";
import { createTaskWorkplaceResolver } from "./workplace";

/**
 * 状態 state のタスク 1 件（実装の作業場所は本体。終えた実装後レビューの回に、☑ が selected の指摘 1 件）と、ワークツリー /tmp/wt-1 のチャット 1 件。
 * send は送る API の代わり（呼ばれたときの様子を確かめてから失敗させる）
 */
async function setupInChat(state: TaskState, selected: boolean, send: TaskStartDeps["sendChat"]) {
  const store = testStore();
  onTestFinished(() => store.close());
  const clock = manualClock(Date.parse("2026-12-01T00:00:00.000Z"));
  const rootDir = tempDir();
  const project = store.projects.create({ name: "p", repo_path: tempDir(), provider: "claude" });
  const busEvents: BusEvent[] = [];
  const notes: TaskNotes = {
    dirOf: (p) => path.join(rootDir, p.name),
    create: async () => undefined,
    move: async () => undefined,
    trash: async () => "",
    ensureFolder: async () => undefined,
    watch: () => undefined,
  };
  /** 頼み直している間として動かしたタスク */
  const asked: number[] = [];
  const noopLog: Log = { info: () => undefined, warn: () => undefined, error: () => undefined };
  const workplace = createTaskWorkplaceResolver({
    directChatIdsOf: (taskId) => service.links.directChatIdsOf(taskId),
    chatOf: (id) => store.chats.get(id),
    workplaceMoves: (id) => store.events.workplaceMoves(id),
  });
  const service = createTaskService({
    db: store.db,
    clock,
    log: noopLog,
    publish: (e) => busEvents.push(e),
    notes,
    chatsOf: () => [],
    chatsChanged: () => undefined,
    importChats: () => new Map(),
    chatMoveOf: () => null,
    implWorkplaceOf: (p, t) => workplace.resolve(p, t),
    locks: { lockOf: () => null, stallOf: () => null, underWorker: () => false, chatLockOf: () => null, busy: () => false, familyOf: () => [], waits: () => false, holdsReservation: () => false, requestWaits: () => false, neverSent: () => false },
    closing: createClosingJobs(() => undefined, clock),
  });
  const task = service.tasks.insert({ project_id: project.id, number: 1, folder: "0001_送れない", state, impl_workplace_kind: "main", impl_worktree_path: null });
  const taskDir = service.folderPathOf(project, task.folder);
  fs.mkdirSync(taskDir, { recursive: true });
  const r1 = service.reviews.createReview(task.id, "impl", { workplace: { kind: "main", worktree_path: null }, snapshot: null, at: clock.iso() });
  const chip = { needsHuman: false, question: null, options: null, skipReason: null };
  service.reviews.addFinding(task.id, { reviewId: r1.id, side: "impl", part: "code", title: "直す指摘", body: "本文", evidence: null, chip, selected, actor: "ai" });
  service.reviews.completeReview(r1.id, clock.iso());
  await service.backupTask(project, task.id);

  const edits = createTaskEdits(service, clock, { chatTitle: () => null, projectName: () => null, freeFor: () => true, linkedTo: () => true }, { mark: () => undefined, cancel: () => undefined, cancels: () => false, dropWaiting: () => 0 });
  const chat = store.chats.create({ project_id: project.id, provider: "claude", title: "作業チャット", status: "completed", worktree_path: "/tmp/wt-1" });
  const start = createTaskStart({
    db: store.db,
    log: noopLog,
    publish: (e) => busEvents.push(e),
    service,
    branchSettings: service.branchSettings,
    chats: { link: () => undefined },
    edits,
    startChat: async () => chat,
    chatOf: (id) => store.chats.get(id),
    implWorkplace: async () => ({ kind: "main", recorded: true }),
    sendChat: send,
    reserveMove: async () => undefined,
    moveOf: () => null,
    heldFor: () => false,
    whileAsking: (taskId, ask) => {
      asked.push(taskId);
      return ask();
    },
    providers: {} as never,
    visible: () => true,
    verifyReview: async () => ({ ok: true }),
  });
  const detail = (): Promise<TaskDetail> => service.detail(project, 1);
  const backup = () => JSON.parse(fs.readFileSync(path.join(taskDir, ".kickoff-task.json"), "utf8"));
  return { project, task, chat, start, service, detail, backup, asked, eventIds: () => service.records.events.list(task.id).map((e) => e.id) };
}

test("fixInChat: 送るのに失敗したら、実装後レビュー確認・記録・実装の作業場所・控えへ戻す（☑ は付けたまま）", async () => {
  let t: Awaited<ReturnType<typeof setupInChat>> | null = null;
  t = await setupInChat("impl_review_checking", true, async () => {
    // 送る瞬間は、修正ステップ作成に移り、頼んだチャットの作業場所を実装の作業場所に記録してある
    const row = t!.service.require(t!.project, 1);
    assert.deepEqual([row.state, row.impl_workplace_kind, row.impl_worktree_path], ["impl_review_fix_step_writing", "worktree", "/tmp/wt-1"]);
    throw new Conflict("送信に失敗しました");
  });
  const { project, task, chat, start, detail, backup, eventIds } = t;
  const before = eventIds();

  await assert.rejects(start.fixInChat(project, 1, { chat_id: chat.id, text: "直して", kind: "review_fix" }), /送信に失敗しました/);

  const after = await detail();
  assert.deepEqual([after.task.state, after.task.state_changed_at], ["impl_review_checking", task.state_changed_at]);
  assert.deepEqual(after.impl_workplace, { kind: "main", recorded: true });
  assert.equal(after.findings[0]?.selected_for_fix, true);
  assert.deepEqual(eventIds(), before);
  const saved = backup();
  assert.deepEqual([saved.state, saved.impl_workplace_kind, saved.impl_worktree_path, saved.history], ["impl_review_checking", "main", null, []]);
});

test("fixInChat: 直す範囲の ☑ が 0 件なら移さずに断り、送らない。いまの状態の直すボタンでない種類も断る", async () => {
  let sent = 0;
  const { project, chat, start, detail } = await setupInChat("impl_review_checking", false, async () => {
    sent += 1;
    throw new Error("呼ばれないはず");
  });
  await assert.rejects(start.fixInChat(project, 1, { chat_id: chat.id, text: "直して", kind: "review_fix" }), new RegExp(NO_FIX_CHECKS));
  await assert.rejects(start.fixInChat(project, 1, { chat_id: chat.id, text: "直して", kind: "spec_fix" }), /実装後レビュー確認のタスクには「仕様修正開始」で頼めません/);
  assert.equal(sent, 0);
  const after = await detail();
  assert.deepEqual([after.task.state, after.findings[0]?.selected_for_fix], ["impl_review_checking", false]);
});

test("reviewInChat: 送るのに失敗したら、実装後レビュー待ちへ戻す（移した記録も消す）", async () => {
  let t: Awaited<ReturnType<typeof setupInChat>> | null = null;
  t = await setupInChat("impl_review_waiting", false, async () => {
    // 送る瞬間は、もう実装後レビュー中（送信待ちに入るときも同じ）。回はまだ始めない（ゲートの onStart で始める）
    assert.equal(t!.service.require(t!.project, 1).state, "impl_reviewing");
    throw new Conflict("送信に失敗しました");
  });
  const { project, task, chat, start, detail, backup, eventIds } = t;
  const before = eventIds();

  await assert.rejects(start.reviewInChat(project, 1, { chat_id: chat.id, text: "レビューして" }), /送信に失敗しました/);

  const after = await detail();
  assert.deepEqual([after.task.state, after.task.state_changed_at, after.task.review_started], ["impl_review_waiting", task.state_changed_at, false]);
  assert.deepEqual(eventIds(), before);
  assert.equal(backup().state, "impl_review_waiting");
});

test("startInChat: 送るのに失敗したら、移す前の状態・実装の作業場所・作業を頼まれたチャットへ戻す。送る瞬間は、移して頼んだチャットを作業を頼まれたチャットにしてある", async () => {
  let t: Awaited<ReturnType<typeof setupInChat>> | null = null;
  t = await setupInChat("impl_waiting", false, async () => {
    const row = t!.service.require(t!.project, 1);
    assert.deepEqual([row.state, row.impl_workplace_kind, row.impl_worktree_path, row.worker_chat_id], ["impl_step_writing", "worktree", "/tmp/wt-1", t!.chat.id]);
    throw new Conflict("送信に失敗しました");
  });
  const { project, task, chat, start, detail, backup, eventIds } = t;
  const before = eventIds();

  await assert.rejects(start.startInChat(project, 1, { chat_id: chat.id, text: "実行して", kind: "execute" }), /送信に失敗しました/);

  const after = await detail();
  assert.deepEqual([after.task.state, after.task.state_changed_at, after.task.worker_chat_id], ["impl_waiting", task.state_changed_at, null]);
  assert.deepEqual(after.impl_workplace, { kind: "main", recorded: true });
  assert.deepEqual(eventIds(), before);
  assert.equal(backup().state, "impl_waiting");
  // 直すボタン・実装後レビューは、それぞれのルートで頼む（400）
  await assert.rejects(start.startInChat(project, 1, { chat_id: chat.id, text: "レビューして", kind: "review" }), /fix-chat、実装後レビューは review-chat/);
});

test("どの頼み方でも、頼み直している間として送る（送れずに戻すとき、待っていた前の予約が先に外れていないように）", async () => {
  const askedBy = async (state: TaskState, ask: (t: Awaited<ReturnType<typeof setupInChat>>) => Promise<unknown>) => {
    const t = await setupInChat(state, true, async () => {
      throw new Conflict("送信に失敗しました");
    });
    await ask(t).catch(() => undefined);
    return t.asked.map((id) => id === t.task.id);
  };
  assert.deepEqual(await askedBy("impl_review_checking", (t) => t.start.fixInChat(t.project, 1, { chat_id: t.chat.id, text: "直して", kind: "review_fix" })), [true]);
  assert.deepEqual(await askedBy("impl_waiting", (t) => t.start.startInChat(t.project, 1, { chat_id: t.chat.id, text: "実行して", kind: "execute" })), [true]);
  assert.deepEqual(await askedBy("impl_review_waiting", (t) => t.start.reviewInChat(t.project, 1, { chat_id: t.chat.id, text: "レビューして" })), [true]);
  assert.deepEqual(await askedBy("impl_waiting", (t) => t.start.newChat(t.project, 1, { text: "実行して", kind: "execute" })), [true]);
});

test("送るのに失敗したら、実装を始めて消えた「✓ 待ちが終わりました」も戻す。送っている間に待ちが変わっていたら戻さない。もう始めていたタスクで、送っている間に開いて消した分も戻さない", async () => {
  const rolledBack = async (changed: boolean, from: TaskState = "impl_waiting") => {
    let t: Awaited<ReturnType<typeof setupInChat>> | null = null;
    t = await setupInChat(from, false, async () => {
      const { service, task } = t!;
      if (from === "implementing") service.tasks.update(task.id, { waits_ended_at: null });
      assert.equal(service.tasks.byId(task.id)?.waits_ended_at, null);
      if (changed) service.waits.add(task.id, 3, null);
      throw new Conflict("送信に失敗しました");
    });
    const { service, project, task, chat, start } = t;
    for (const number of [2, 3]) service.tasks.insert({ project_id: project.id, number, folder: `000${number}_相手`, state: "done", impl_workplace_kind: null, impl_worktree_path: null });
    service.waits.add(task.id, 2, null);
    service.tasks.update(task.id, { waits_ended_at: "2026-12-01T00:00:00.000Z" });
    await assert.rejects(start.startInChat(project, 1, { chat_id: chat.id, text: "実行して", kind: from === "implementing" ? "continue" : "execute" }), /送信に失敗しました/);
    const row = service.require(project, 1);
    return [row.state, row.waits_ended_at];
  };
  assert.deepEqual(await rolledBack(false), ["impl_waiting", "2026-12-01T00:00:00.000Z"]);
  assert.deepEqual(await rolledBack(true), ["impl_waiting", null]);
  assert.deepEqual(await rolledBack(false, "implementing"), ["implementing", null]);
});
