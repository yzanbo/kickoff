// API のテスト: 「✓ 待ちが終わりました」。付けるのは人が［完了にする］で完了にしたときだけで、出すかは相手のいまの状態も見て決める（waitModel.ts の showsWaitsEnded）。
// 頼むボタンを取り消したときに戻すのは start.inChat.test.ts
import assert from "node:assert/strict";
import { onTestFinished, test } from "vitest";
import type { TaskState } from "@shared/chat/chatTask";
import type { BusEvent } from "@shared/foundation/contract";
import type { ClosingOutcome } from "@shared/tasks/closing";
import type { TaskDetail, TaskPatch } from "@shared/tasks/types";
import type { TaskWaitsBody } from "@shared/tasks/waits";
import { sendAndWait } from "@/features/chat/core/testing";
import { setup, watchTools } from "@/app/core/testing/testServer";

async function setupEnded(...names: string[]) {
  const t = setup({ features: ["tasks"] });
  const projectId = t.project.id;
  const params = (number: number) => ({ projectId, number });
  for (const name of names) assert.equal((await t.api("POST /api/projects/:projectId/tasks", { params: { projectId }, body: { name } })).status, 201);
  const detail = async (number: number) => (await t.api("GET /api/projects/:projectId/tasks/:number", { params: params(number) })).body as TaskDetail;
  const patch = async (number: number, body: TaskPatch) => {
    const res = await t.api("PATCH /api/projects/:projectId/tasks/:number", { params: params(number), body });
    assert.equal(res.status, 200, JSON.stringify(res.body));
  };
  const move = (number: number, state: TaskState) => patch(number, { state, via: "menu" });
  const save = async (number: number, body: Partial<TaskWaitsBody>) => {
    const res = await t.api("POST /api/projects/:projectId/tasks/:number/waits", { params: params(number), body: { add: [], remove: [], reasons: [], ...body } });
    assert.equal(res.status, 200, JSON.stringify(res.body));
  };
  const wait = (number: number, ...targets: number[]) => save(number, { add: targets.map((target) => ({ number: target, reason: null })) });
  /** 完了確認へ移してから［完了にする］を押し、この完了で待ちが終わったタスクを返す */
  const finish = async (number: number) => {
    await move(number, "done_checking");
    const body = { to: "done" as const, chat_action: "keep" as const, picks: [], counted: { remotes: [], merged: [] }, window_id: null };
    const out = (await t.api("POST /api/projects/:projectId/tasks/:number/cleanup", { params: params(number), body })).body as ClosingOutcome;
    if (out.kind !== "finished") throw new Error(`完了にできません: ${JSON.stringify(out)}`);
    return out.ended_waits;
  };
  const seen = async (number: number) => assert.equal((await t.api("DELETE /api/projects/:projectId/tasks/:number/waits-ended", { params: params(number) })).status, 204);
  const ended = async (number: number) => (await detail(number)).task.waits_ended;
  return { ...t, detail, patch, move, save, wait, finish, seen, ended };
}

test("最後の相手を完了にしたときに付き、待っていたタスクを返す（ほかの相手が残っていれば付かない）。待つ側の状態は変えない", async () => {
  const { wait, finish, ended, detail } = await setupEnded("待つ側 A", "待つ側 B", "相手 A", "相手 B");
  await wait(1, 3, 4);
  await wait(2, 4);
  assert.deepEqual(await finish(3), []);
  assert.deepEqual([await ended(1), await ended(2)], [false, false]);
  assert.deepEqual(await finish(4), [
    { number: 1, name: "待つ側 A" },
    { number: 2, name: "待つ側 B" },
  ]);
  assert.deepEqual([await ended(1), await ended(2), (await detail(1)).task.state], [true, true, "spec_writing"]);
});

test("相手が作業に戻ると隠れ、完了に戻るとまた出る。隠れている間に開いても消えず、出ているときに開くと消える", async () => {
  const t = await setupEnded("待つ側", "相手");
  const { wait, move, patch, finish, seen, ended, bus } = t;
  await wait(1, 2);
  // 人が元に戻せるのは AI が取消にしたときなので、AI のツールで取消にする
  const tools = watchTools(t, t.mcpTools);
  await sendAndWait(t, { projectId: t.project.id, text: "頼む" });
  const cancel = () => tools.call("edit_task", { kind: "state", number: 2, state: "cancelled" }, tools.lastTools());
  await finish(2);
  await cancel();
  assert.equal(await ended(1), false);
  const events: BusEvent[] = [];
  const stop = bus.subscribe((e) => void events.push(e));
  onTestFinished(stop);
  await seen(1);
  stop();
  assert.deepEqual(events, []);
  // 元に戻すのは新しい完了ではないので付けないが、開いて消していなければ、前に付いた「✓」がまた出る
  await patch(2, { state: "done", via: "undo" });
  assert.equal(await ended(1), true);
  await seen(1);
  assert.equal(await ended(1), false);
  await cancel();
  await patch(2, { state: "done", via: "undo" });
  assert.equal(await ended(1), false);
  // 作業に戻して、もう一度［完了にする］を押せば、また知らせる
  await move(2, "impl_review_checking");
  assert.deepEqual([await finish(2), await ended(1)], [[{ number: 1, name: "待つ側" }], true]);
});

test("完了した相手のレビューを始めて中断すると、知らせずに完了へ戻り、消していなかった「✓」がまた出る", async () => {
  const t = await setupEnded("待つ側", "相手");
  const { wait, patch, finish, ended, detail } = t;
  await wait(1, 2);
  await finish(2);
  const tools = watchTools(t, t.mcpTools);
  await sendAndWait(t, { projectId: t.project.id, text: "頼む" });
  await tools.call("edit_task", { kind: "state", number: 2, state: "impl_reviewing" }, tools.lastTools());
  assert.deepEqual([(await detail(2)).task.review_back_state, await ended(1)], ["done", false]);
  await patch(2, { state: "done", via: "undo" });
  assert.deepEqual([(await detail(2)).task.state, await ended(1)], ["done", true]);
});

test("消えるとき: 待ちを足した・外した・実装を新しく始めた・取消になった。理由だけ直した・実装の前の移しでは残る", async () => {
  const t = await setupEnded("足す", "外す", "始める", "取消", "相手 A", "相手 B", "残り");
  const { wait, save, move, finish, ended, detail } = t;
  for (const number of [1, 3, 4]) await wait(number, 5);
  await wait(2, 5, 6);
  await finish(6);
  await finish(5);
  assert.deepEqual([await ended(1), await ended(2), await ended(3), await ended(4)], [true, true, true, true]);

  await save(1, { reasons: [{ id: (await detail(1)).task.waits[0]!.id, reason: "直した" }] });
  assert.equal(await ended(1), true);
  await wait(1, 7);
  assert.equal(await ended(1), false);

  await save(2, { remove: [(await detail(2)).task.waits[0]!.id] });
  assert.equal(await ended(2), false);

  await move(3, "impl_waiting");
  assert.equal(await ended(3), true);
  // 青の状態へは、人は頼むボタンか AI で移す
  const tools = watchTools(t, t.mcpTools);
  await sendAndWait(t, { projectId: t.project.id, text: "頼む" });
  await tools.call("edit_task", { kind: "state", number: 3, state: "impl_step_writing" }, tools.lastTools());
  assert.equal(await ended(3), false);

  await move(4, "cancelled");
  await move(4, "spec_writing");
  assert.equal(await ended(4), false);
});

test("待つ側のレビューを中断して移すとき: 通るだけの完了では残り、完了に着いたとき・実装を新しく始めたときは消える", async () => {
  const t = await setupEnded("通る", "着く", "始める", "相手");
  const { wait, finish, ended, detail } = t;
  const tools = watchTools(t, t.mcpTools);
  await sendAndWait(t, { projectId: t.project.id, text: "頼む" });
  const toAi = (number: number, state: TaskState) => tools.call("edit_task", { kind: "state", number, state }, tools.lastTools());
  for (const number of [1, 2, 3]) await wait(number, 4);
  // 完了してからレビューを始めると、中断したときに完了へ戻る
  for (const number of [1, 2]) {
    await finish(number);
    await toAi(number, "impl_reviewing");
  }
  await toAi(3, "spec_reviewing");
  assert.equal((await finish(4)).length, 3);
  assert.deepEqual([await ended(1), await ended(2), await ended(3)], [true, true, true]);

  await toAi(1, "impl_waiting");
  assert.deepEqual([(await detail(1)).task.state, await ended(1)], ["impl_waiting", true]);
  await toAi(2, "done");
  await toAi(2, "impl_waiting");
  assert.equal(await ended(2), false);
  await toAi(3, "impl_step_writing");
  assert.equal(await ended(3), false);
});

test("完了・取消から始めた仕様レビューを中断して実装を始めたら、「✓」は消える（通った完了からでなく、仕様レビュー中から始めたと見る）", async () => {
  const t = await setupEnded("完了から", "取消から", "相手");
  const { wait, finish, move, ended, detail } = t;
  const tools = watchTools(t, t.mcpTools);
  await sendAndWait(t, { projectId: t.project.id, text: "頼む" });
  const toAi = (number: number, state: TaskState) => tools.call("edit_task", { kind: "state", number, state }, tools.lastTools());
  for (const number of [1, 2]) await wait(number, 3);
  await finish(1);
  await move(2, "cancelled");
  for (const number of [1, 2]) await toAi(number, "spec_reviewing");
  assert.equal((await finish(3)).length, 2);
  assert.deepEqual([await ended(1), await ended(2)], [true, true]);
  await toAi(1, "impl_step_writing");
  await toAi(2, "implementing");
  assert.deepEqual([(await detail(1)).task.state, (await detail(2)).task.state], ["impl_step_writing", "implementing"]);
  assert.deepEqual([await ended(1), await ended(2)], [false, false]);
});

test("待つ側が取消なら知らせない。待たれていないタスクの完了では何も返さない", async () => {
  const { wait, move, finish } = await setupEnded("待つ側", "相手", "ほか");
  await wait(1, 2);
  await move(1, "cancelled");
  assert.deepEqual([await finish(3), await finish(2)], [[], []]);
});
