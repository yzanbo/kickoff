// API のテスト: 片付けの知らせ（完了確認のあいだと、AI が取消にしたときに出す）と、知らせのボタン（［完了にする］・［片付ける］・× で閉じる・
// ［完了にしない］= 元に戻す（via: undo）で戻す先へだけ戻す）・戻す先のロックとつないだチャットの作業中・変わったときの SSE の送り直し。
// 決まりは closing/closingModel.test.ts、ワークツリーも消す筋書きは src/app/core/scenarios/taskClosing.test.ts
import assert from "node:assert/strict";
import { onTestFinished, test } from "vitest";
import type { BusEvent } from "@shared/foundation/contract";
import { CLOSING_NOT_SHOWN, closingWaitNote, type ClosingBody, type ClosingOutcome, type TaskClosing } from "@shared/tasks/closing";
import { DONE_ENTRY_NOTE, UNDO_ONLY } from "@shared/tasks/flow";
import { lockMoveNotice, type TaskLock } from "@shared/tasks/lock";
import type { TaskDetail, TaskPatch } from "@shared/tasks/types";
import { isBusy, untilIdle } from "@/features/chat/core/testing";
import { errorOf, setup, until, watchTools } from "@/app/core/testing/testServer";

function setupCleanup() {
  const t = setup({ features: ["tasks"] });
  const projectId = t.project.id;
  const params = { projectId, number: 1 };
  const tools = watchTools(t, t.mcpTools);
  const detail = async () => (await t.api("GET /api/projects/:projectId/tasks/:number", { params })).body as TaskDetail;
  const notice = async () => (await detail()).task.closing;
  const patch = (body: TaskPatch) => t.api("PATCH /api/projects/:projectId/tasks/:number", { params, body });
  const close = (body: Partial<ClosingBody>) =>
    t.api("POST /api/projects/:projectId/tasks/:number/cleanup", { params, body: { to: null, chat_action: "keep", picks: [], counted: { remotes: [], merged: [] }, window_id: null, ...body } });
  const cleanup = (chat_action: ClosingBody["chat_action"]) => close({ chat_action });
  const dismiss = () => t.api("DELETE /api/projects/:projectId/tasks/:number/cleanup-notice", { params });
  const link = async (chatId: number) => assert.equal((await t.api("POST /api/projects/:projectId/tasks/:number/chats", { params, body: { chat_id: chatId } })).status, 201);
  /** チャット（parent を渡せばその子チャット。送らない） */
  const chat = (title: string, parent?: number) =>
    t.store.chats.create({ project_id: projectId, provider: "claude", title, status: "completed", ...(parent === undefined ? {} : { parent_chat_id: parent }) }).id;
  /** チャットを作って送り、終わったらその作業の AI のツールで状態を移す関数を返す（同じチャットの次の作業でも、呼んだチャットは同じ） */
  const aiChat = async (title: string) => {
    const id = chat(title);
    const before = t.provider.prompts.length;
    assert.equal((await t.api("POST /api/chats/:chatId/messages", { params: { chatId: id }, body: { text: "x" } })).status, 200);
    await until(async () => t.provider.prompts.length > before && !(await isBusy(t, id)));
    const servers = tools.lastTools();
    const move = (state: string, extra: Record<string, unknown> = {}) => tools.call("edit_task", { kind: "state", number: 1, state, ...extra }, servers);
    return { id, move };
  };
  /** タスクのルートを通らずに、そのチャットを作業中にする（返した関数で終える） */
  const keepBusy = async (chatId: number) => {
    const release = t.provider.hold();
    assert.equal((await t.api("POST /api/chats/:chatId/messages", { params: { chatId }, body: { text: "作業" } })).status, 200);
    await until(() => isBusy(t, chatId));
    return async () => {
      release();
      await untilIdle(t, chatId);
    };
  };
  /** ステップを 1 つ書いて実装中にしたタスク 1「片付け」（作業を頼まれたチャットはない） */
  const implementing = async () => {
    assert.equal((await t.api("POST /api/projects/:projectId/tasks", { params: { projectId }, body: { name: "片付け" } })).status, 201);
    assert.equal((await t.api("POST /api/projects/:projectId/tasks/:number/steps", { params, body: { text: "作る" } })).status, 201);
    assert.equal((await patch({ state: "impl_waiting", via: "menu" })).status, 200);
    assert.equal((await patch({ state: "implementing", via: "start" })).status, 200);
  };
  /** つないだチャットのアーカイブの様子（ID の順） */
  const archived = (d: TaskDetail) => d.chats.map((c) => [c.id, c.archived_at !== null]).sort((a, b) => Number(a[0]) - Number(b[0]));
  return { ...t, projectId, detail, notice, patch, close, cleanup, dismiss, link, chat, aiChat, keepBusy, implementing, archived };
}

/** 記録に残した片付け: 人か AI か・どの片付けか・アーカイブした数・取り消した再開の数・残したチャット（古い順） */
const closings = (d: TaskDetail) =>
  d.events.flatMap(({ actor, detail }) => (detail.kind === "closing" ? [[actor, detail.to, detail.result.archived, detail.result.dropped, detail.result.kept_chats]] : []));
/** 知らせの形（変わる所だけを書く） */
const shown = (patch: Partial<TaskClosing>): TaskClosing => ({ back: "implementing", back_lock: null, working: [], waiting: 0, running: false, last: null, ...patch });
/** 片付けた答えの 1 件（全部済んでいなければ落とす） */
const finished = (res: { status: number; body: unknown }): TaskDetail => {
  const outcome = res.body as ClosingOutcome;
  assert.deepEqual([res.status, outcome.kind], [200, "finished"], JSON.stringify(res.body));
  return (outcome as Extract<ClosingOutcome, { kind: "finished" }>).task;
};
const busyLock = (chatId: number, name: string): TaskLock => ({ kind: "busy", chat_id: chatId, chat_name: name, has_queue: false });

test("完了確認のあいだは、誰が移しても出す（× では閉じない）。取消は AI が移したときだけ出し、× で閉じる。戻す先は移す前の状態で、ほかの状態へ移すと消える", async () => {
  const { notice, patch, dismiss, aiChat, implementing } = setupCleanup();
  await implementing();
  const ai = await aiChat("実装");
  // AI には、片付けは利用者が知らせで選ぶと返す
  assert.match(await ai.move("done_checking"), /片付け（つないだチャットのアーカイブか削除・ワークツリーを消す）は、利用者が 1 件の画面の片付けの知らせで選びます。/);
  assert.deepEqual(await notice(), shown({}));

  // 人がほかの状態へ移すと消え、人が完了確認にしてもまた出る。人が取消にしたときは出さない
  assert.equal((await patch({ state: "impl_review_checking", via: "menu" })).status, 200);
  assert.equal(await notice(), null);
  assert.equal((await patch({ state: "done_checking", via: "menu" })).status, 200);
  assert.deepEqual(await notice(), shown({ back: "impl_review_checking" }));
  assert.equal((await patch({ state: "cancelled", via: "menu" })).status, 200);
  assert.equal(await notice(), null);

  // AI が取消にすると出る。AI がほかの状態へ移しても消える
  assert.equal((await patch({ state: "impl_review_checking", via: "menu" })).status, 200);
  await ai.move("cancelled", { reason: "やめた" });
  assert.equal((await notice())?.back, "impl_review_checking");
  await ai.move("impl_review_waiting");
  assert.equal(await notice(), null);
  await ai.move("done_checking");
  assert.equal((await notice())?.back, "impl_review_waiting");

  // 完了確認は × で閉じない。取消の知らせは閉じる（状態は変えない。出ていなければ何もしない）
  assert.equal((await dismiss()).body.task.closing?.back, "impl_review_waiting");
  await ai.move("cancelled");
  const closed = await dismiss();
  assert.deepEqual([closed.status, closed.body.task.state, closed.body.task.closing], [200, "cancelled", null]);
  assert.deepEqual([(await dismiss()).status, await notice()], [200, null]);
});

test("［完了にしない］（元に戻す）: 知らせの戻す先へだけ戻せる（ほかの先・知らせのないときは 400。名前と一緒でも何も変えない）。戻すと知らせは消え、作業を頼まれたチャットは空。レビュー中から移したときは、レビュー中を飛ばした、その前の状態", async () => {
  const { detail, notice, patch, aiChat, implementing } = setupCleanup();
  await implementing();
  const ai = await aiChat("実装");
  const plain = await patch({ state: "impl_waiting", via: "undo" });
  assert.deepEqual([plain.status, errorOf(plain)], [400, UNDO_ONLY]);

  await ai.move("done_checking");
  for (const body of [
    { state: "impl_waiting", via: "undo" },
    { state: "impl_waiting", via: "undo", name: "名前も一緒に" },
  ] satisfies TaskPatch[]) {
    const refused = await patch(body);
    assert.deepEqual([refused.status, errorOf(refused)], [400, UNDO_ONLY], JSON.stringify(body));
  }
  assert.deepEqual([(await detail()).task.name, (await detail()).task.state], ["片付け", "done_checking"]);
  const back = await patch({ state: "implementing", via: "undo" });
  assert.deepEqual([back.status, back.body.task.state, back.body.task.worker_chat_id, back.body.task.closing], [200, "implementing", null, null]);
  // 戻したあとは知らせがないので、元に戻すでは移せない
  assert.equal((await patch({ state: "done", via: "undo" })).status, 400);

  // AI がレビュー中から移すと、中断して戻った先が戻す先（状態の履歴は 2 行）
  await ai.move("impl_reviewing");
  await ai.move("done_checking");
  assert.deepEqual((await detail()).events.flatMap((e) => (e.detail.kind === "state" ? [`${e.detail.from}→${e.detail.to}`] : [])).slice(-3), [
    "implementing→impl_reviewing",
    "impl_reviewing→implementing",
    "implementing→done_checking",
  ]);
  assert.equal((await notice())?.back, "implementing");
  assert.equal((await patch({ state: "implementing", via: "undo" })).status, 200);
});

test("戻す先が青で、完了確認にした AI のチャットか子孫が作業中のあいだは［完了にしない］を断る（ロックと同じ文。名前と一緒でも何も変えない）。終わると戻せる。チャットを消すと戻す先のロックは見ない", async () => {
  const { api, detail, notice, patch, chat, aiChat, keepBusy, implementing } = setupCleanup();
  await implementing();
  const ai = await aiChat("実装");
  const child = chat("子", ai.id);
  await ai.move("done_checking");

  const finishChild = await keepBusy(child);
  assert.deepEqual((await notice())?.back_lock, busyLock(child, "子"));
  for (const body of [
    { state: "implementing", via: "undo" },
    { state: "implementing", via: "undo", name: "名前も一緒に" },
  ] satisfies TaskPatch[]) {
    const refused = await patch(body);
    assert.deepEqual([refused.status, errorOf(refused)], [409, lockMoveNotice(busyLock(child, "子"))], JSON.stringify(body));
  }
  assert.deepEqual([(await detail()).task.name, (await detail()).task.state], ["片付け", "done_checking"]);
  await finishChild();
  assert.equal((await notice())?.back_lock, null);

  // 完了確認にした AI のチャット自身が作業中でも断る
  const finishAi = await keepBusy(ai.id);
  assert.deepEqual((await notice())?.back_lock, busyLock(ai.id, "実装"));
  assert.equal((await patch({ state: "implementing", via: "undo" })).status, 409);
  await finishAi();

  // 戻す先が青でなければ、作業中でも戻せる
  assert.equal((await patch({ state: "impl_review_waiting", via: "menu" })).status, 200);
  await ai.move("done_checking");
  const finishAgain = await keepBusy(ai.id);
  assert.deepEqual(await notice(), shown({ back: "impl_review_waiting" }));
  assert.equal((await patch({ state: "impl_review_waiting", via: "undo" })).status, 200);
  await finishAgain();

  // 完了確認にした AI のチャットを消しても知らせは残り、戻す先のロックは見ずに戻せる
  assert.equal((await patch({ state: "implementing", via: "notice" })).status, 200);
  await ai.move("done_checking");
  assert.equal((await api("DELETE /api/chats/:chatId", { params: { chatId: ai.id } })).status, 200);
  assert.deepEqual(await notice(), shown({}));
  assert.equal((await patch({ state: "implementing", via: "undo" })).status, 200);
});

test("［片付ける］: 知らせが出ていなければ断る。選ばなければアーカイブせずに知らせを消し、選べばつないだチャット（子孫も）をアーカイブして消す。つないだチャットが作業中のあいだは断る（何も変えない）", async () => {
  const { detail, notice, patch, cleanup, link, chat, aiChat, keepBusy, implementing, archived } = setupCleanup();
  await implementing();
  const ai = await aiChat("実装");
  await link(ai.id);
  const child = chat("子", ai.id);
  const none = await cleanup("archive");
  assert.deepEqual([none.status, errorOf(none)], [409, CLOSING_NOT_SHOWN]);

  await ai.move("cancelled");
  const kept = finished(await cleanup("keep"));
  assert.deepEqual([kept.task.state, kept.task.closing], ["cancelled", null]);
  assert.deepEqual(archived(kept), [[ai.id, false], [child, false]]);
  assert.deepEqual([(await cleanup("archive")).status, archived(await detail())], [409, [[ai.id, false], [child, false]]]);

  // つないだチャットの子孫が作業中のあいだは断り、終わると片付けられる
  assert.equal((await patch({ state: "impl_review_checking", via: "menu" })).status, 200);
  await ai.move("cancelled");
  const finish = await keepBusy(child);
  assert.deepEqual(await notice(), shown({ back: "impl_review_checking", working: [{ id: child, name: "子" }] }));
  const busy = await cleanup("archive");
  assert.deepEqual([busy.status, errorOf(busy)], [409, closingWaitNote(null)]);
  assert.deepEqual([archived(await detail()), (await notice())?.working.length], [[[ai.id, false], [child, false]], 1]);
  await finish();
  const cleaned = finished(await cleanup("archive"));
  assert.deepEqual([cleaned.task.state, cleaned.task.closing], ["cancelled", null]);
  assert.deepEqual(archived(cleaned), [[ai.id, true], [child, true]]);
});

test("完了にするときに削除を選ぶ: つないだチャットを子孫ごとゴミ箱に入れ、件数を記録に残す。ゴミ箱から戻すと、同じタスクにつながって戻る", async () => {
  const { api, projectId, detail, patch, close, link, chat, implementing, archived } = setupCleanup();
  await implementing();
  const [top, old] = [chat("実装"), chat("前の作業")];
  const child = chat("子", top);
  for (const id of [top, old]) await link(id);
  // アーカイブ済みのチャットは片付ける数に入らないので、削除を選んでも残す
  assert.equal((await api("PATCH /api/chats/:chatId", { params: { chatId: old }, body: { archived: true } })).status, 200);
  assert.equal((await patch({ state: "done_checking", via: "menu" })).status, 200);
  const done = finished(await close({ to: "done", chat_action: "delete" }));
  assert.deepEqual([done.task.state, archived(done)], ["done", [[old, true]]]);
  assert.deepEqual(done.events.flatMap(({ detail: d }) => (d.kind === "closing" ? [[d.result.archived, d.result.trashed]] : [])), [[0, 1]]);

  const trash = (await api("GET /api/projects/:projectId/trash", { params: { projectId } })).body;
  assert.deepEqual(trash.map((i) => i.label), ["実装"]);
  assert.equal((await api("POST /api/trash/:itemId/restore", { params: { itemId: trash[0].id }, body: {} })).status, 200);
  assert.deepEqual(archived(await detail()), [[top, false], [old, true], [child, false]]);
});

test("知らせの出ているタスクは、戻す先のロック・つないだチャットの作業中が変わると知らせ（tasks）を出し直す", async () => {
  const { bus, projectId, notice, link, aiChat, keepBusy, implementing } = setupCleanup();
  await implementing();
  const ai = await aiChat("実装");
  await link(ai.id);
  await ai.move("done_checking");
  const events: BusEvent[] = [];
  onTestFinished(bus.subscribe((e) => void events.push(e)));
  const published = () => events.filter((e) => e.type === "tasks" && e.project_id === projectId && e.number === 1).length;

  const finish = await keepBusy(ai.id);
  await until(() => published() === 1);
  assert.deepEqual(await notice(), shown({ back_lock: busyLock(ai.id, "実装"), working: [{ id: ai.id, name: "実装" }] }));
  await finish();
  await until(() => published() === 2);
  assert.deepEqual(await notice(), shown({}));
});

test("取消に着いたら、つないだチャットの待っている再開をやめる（指示は止めた送信待ちに残す・作業中のチャットは除く）。AI が取消にしたら、知らせに件数を出し、ほかの状態へ移すと消える", async () => {
  const { store, runner, detail, notice, patch, link, chat, aiChat, implementing } = setupCleanup();
  await implementing();
  const ai = await aiChat("実装");
  await link(ai.id);
  const child = chat("子", ai.id);
  const queue = async () => {
    await runner.message(child, { text: "あとで", when: "later", hold: true });
    assert.ok(runner.waitsToResume(child));
  };
  await queue();
  // 取消でない状態へ移しても、やめない
  await ai.move("impl_review_waiting");
  assert.ok(runner.waitsToResume(child));
  await ai.move("cancelled", { reason: "やめた" });
  assert.deepEqual([runner.waitsToResume(child), runner.queueState(child).paused, runner.queueState(child).messages.map((m) => m.text)], [false, true, ["あとで"]]);
  assert.deepEqual([(await notice())?.waiting, (await notice())?.last?.dropped], [0, 1]);
  assert.equal((await patch({ state: "impl_review_waiting", via: "undo" })).status, 200);
  assert.equal((await detail()).task.closing, null);

  // 人のメニューからの取消でも、やめる
  await runner.queue(child, [{ op: "clear" }, { op: "set_paused", paused: false }]);
  await queue();
  assert.equal((await patch({ state: "cancelled", via: "menu" })).status, 200);
  assert.equal(runner.waitsToResume(child), false);
  // 取り消した再開は、移した人の記録に残る
  assert.deepEqual(closings(await detail()), [["ai", "cancelled", 0, 1, []], ["user", "cancelled", 0, 1, []]]);

  // 記録を書けなくても、取消への移しは済む
  assert.equal((await patch({ state: "impl_review_waiting", via: "menu" })).status, 200);
  await runner.queue(child, [{ op: "clear" }, { op: "set_paused", paused: false }]);
  await queue();
  store.db.exec("CREATE TRIGGER refuse_closing BEFORE INSERT ON task_events WHEN NEW.kind = 'closing' BEGIN SELECT RAISE(ABORT, '書けない'); END");
  assert.equal((await patch({ state: "cancelled", via: "menu" })).status, 200);
  assert.deepEqual([(await detail()).task.state, runner.waitsToResume(child), closings(await detail()).length], ["cancelled", false, 2]);
});

test("［片付ける］は、アーカイブを選ばなくても、残っている再開をやめる（移した AI のチャットは作業中なので、取消に着いたときの取り消しから除かれている）", async () => {
  const { runner, notice, cleanup, link, aiChat, implementing } = setupCleanup();
  await implementing();
  const ai = await aiChat("実装");
  await link(ai.id);
  await ai.move("cancelled");
  await runner.message(ai.id, { text: "あとで", when: "later", hold: true });
  assert.equal((await notice())?.waiting, 1);
  const done = finished(await cleanup("keep"));
  assert.equal(done.task.closing, null);
  // ［片付ける］は、そのときの状態の片付けとして残す
  assert.deepEqual(closings(done), [["user", "cancelled", 0, 1, []]]);
  assert.deepEqual([runner.waitsToResume(ai.id), runner.queueState(ai.id).paused, runner.queueState(ai.id).messages.map((m) => m.text)], [false, true, ["あとで"]]);
});

test("人が取消にする片付け: 作業中の家系は残して取消にし、残したことは失敗に数えず、名前を返す", async () => {
  const { detail, link, chat, close, keepBusy, implementing, archived } = setupCleanup();
  await implementing();
  const [idle, busy] = [chat("終わった"), chat("作業中")];
  await link(idle);
  await link(busy);
  const finish = await keepBusy(busy);
  const res = await close({ to: "cancelled", cancel_reason: "いらない", chat_action: "archive" });
  const done = finished(res);
  assert.deepEqual((res.body as Extract<ClosingOutcome, { kind: "finished" }>).kept_chats, ["作業中"]);
  assert.deepEqual([done.task.state, done.task.cancel_reason, archived(done)], ["cancelled", "いらない", [[idle, true], [busy, false]]]);
  assert.deepEqual(closings(done), [["user", "cancelled", 1, 0, ["作業中"]]]);
  await finish();
  assert.equal((await detail()).task.closing, null);
});

test("完了にする: 完了確認からだけ。つないだチャットの作業が終わるまで断り、終わると印のない完了になる。［片付ける］と完了への直の移しは断る", async () => {
  const { detail, notice, patch, close, cleanup, link, aiChat, keepBusy, implementing } = setupCleanup();
  await implementing();
  const ai = await aiChat("実装");
  await link(ai.id);
  const early = await close({ to: "done" });
  assert.deepEqual([early.status, errorOf(early), (await detail()).task.state], [409, DONE_ENTRY_NOTE, "implementing"]);
  // AI は、頼まれても完了確認で止まる
  await assert.rejects(ai.move("done"), /完了にできるのは利用者だけです.*完了確認（done_checking）/);
  await ai.move("done_checking");
  for (const via of ["menu", "drag", "notice", "undo"] as const) {
    const refused = await patch({ state: "done", via, name: "名前も一緒に" });
    assert.equal(refused.status, 400, via);
  }
  assert.deepEqual([(await detail()).task.name, (await detail()).task.state], ["片付け", "done_checking"]);
  assert.deepEqual([(await cleanup("keep")).status, (await detail()).task.state], [409, "done_checking"]);

  const finish = await keepBusy(ai.id);
  const busy = await close({ to: "done" });
  assert.deepEqual([busy.status, errorOf(busy)], [409, closingWaitNote("done")]);
  await finish();
  const done = finished(await close({ to: "done" }));
  // 何も片付けなければ、記録に残さない
  assert.deepEqual([done.task.state, await notice(), closings(done)], ["done", null, []]);
});

test("前に確かめた完了へ戻すだけなら、完了確認を通らない: 完了のタスクのレビューの中断（回が始まる前もあとも、人も AI も）と、AI が取消にしたのを戻す。知らせは出ない", async () => {
  const { detail, notice, patch, close, aiChat, implementing } = setupCleanup();
  await implementing();
  assert.equal((await patch({ state: "done_checking", via: "menu" })).status, 200);
  finished(await close({ to: "done" }));
  const ai = await aiChat("レビュー");
  const done = async (label: string) => assert.deepEqual([(await detail()).task.state, await notice()], ["done", null], label);

  const answer = await ai.move("impl_reviewing");
  assert.match(answer, /実装後レビュー中にしました/);
  assert.match(await ai.move("done"), /レビューを中断しました.*利用者が前に確かめた完了/);
  await done("AI の中断");
  await ai.move("impl_reviewing");
  assert.equal((await patch({ state: "done", via: "undo" })).status, 200);
  await done("人の中断");
  // 頼むボタンで入った、回が始まる前のレビュー中
  assert.equal((await patch({ state: "impl_reviewing", via: "start" })).status, 200);
  assert.equal((await patch({ state: "done", via: "undo" })).status, 200);
  await done("回が始まる前の人の中断");
  assert.equal((await patch({ state: "impl_reviewing", via: "start" })).status, 200);
  await ai.move("done");
  await done("回が始まる前の AI の中断");

  await ai.move("cancelled");
  assert.equal((await notice())?.back, "done");
  assert.equal((await patch({ state: "done", via: "undo" })).status, 200);
  await done("取消を戻す");
});

test("前の Kickoff で AI が完了にしたときの知らせ（印の付いた完了）は残り、片付けるか × で消える", async () => {
  const { store, detail, notice, patch, close, cleanup, dismiss, implementing } = setupCleanup();
  await implementing();
  assert.equal((await patch({ state: "done_checking", via: "menu" })).status, 200);
  finished(await close({ to: "done" }));
  const { id } = store.db.prepare("SELECT id FROM tasks WHERE number = 1").get() as { id: number };
  const mark = () => store.db.prepare("UPDATE tasks SET cleanup_notice_at = '2026-12-01T00:00:00.000Z' WHERE id = ?").run(id);
  mark();
  assert.equal((await notice())?.back, "done_checking");
  assert.equal(finished(await cleanup("keep")).task.closing, null);
  mark();
  assert.equal((await dismiss()).body.task.closing, null);
  assert.equal((await detail()).task.state, "done");
});
