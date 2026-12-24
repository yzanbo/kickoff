// AI のツール: 完了待ち（edit_task の add_waits・remove_waits。まとめて渡す・1 つでもだめなら変えない・理由だけ直す・新しく付いた分の印・ほかのプロジェクトの承認）と、
// list_tasks・read_task・指示に添える文脈での見え方（文脈は、相手の状態が動くだけでは変わらない）、始める前に 1 回聞く案内が出る時と出ない時
import assert from "node:assert/strict";
import { onTestFinished, test } from "vitest";
import type { TaskState } from "@shared/chat/chatTask";
import { WAITS_BEFORE_MERGE } from "@shared/tasks/promptRules";
import { waitsMarkOf } from "@shared/tasks/tools";
import type { TaskDetail } from "@shared/tasks/types";
import type { TaskWaitsBody } from "@shared/tasks/waits";
import { sendAndWait, untilIdle } from "@/features/chat/core/testing";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { setup, watchTools } from "@/app/core/testing/testServer";

async function setupWaitTools(...names: string[]) {
  const t = setup({ features: ["tasks"] });
  const projectId = t.project.id;
  const tools = watchTools(t, t.mcpTools);
  for (const name of names) assert.equal((await t.api("POST /api/projects/:projectId/tasks", { params: { projectId }, body: { name } })).status, 201);
  const detail = async (number: number) => (await t.api("GET /api/projects/:projectId/tasks/:number", { params: { projectId, number } })).body as TaskDetail;
  const waits = async (number: number) => (await detail(number)).task.waits.map((w) => [w.number, w.reason]);
  const move = async (number: number, state: TaskState) =>
    assert.equal((await t.api("PATCH /api/projects/:projectId/tasks/:number", { params: { projectId, number }, body: { state, via: "menu" } })).status, 200);
  /** そのプロジェクトの新しいチャットで 1 回送り、その作業のツール */
  const chatWithTools = async (of = projectId) => {
    const chatId = await sendAndWait(t, { projectId: of, text: "x" });
    const servers = tools.lastTools();
    return { chatId, call: (name: string, args: Record<string, unknown> = {}) => tools.call(name, args, servers) };
  };
  /** 続きを送り、その作業の指示に添えた文脈（前と同じ中身なら添えないので空） */
  const contextOf = async (chatId: number) => {
    await t.api("POST /api/chats/:chatId/messages", { params: { chatId }, body: { text: "続き" } });
    await untilIdle(t, chatId);
    return t.provider.lastTurnContext ?? "";
  };
  return { ...t, projectId, tools, detail, waits, move, chatWithTools, contextOf };
}

test("add_waits: まとめて付け、新しく付いた分だけを印に入れる。もう付いている相手は理由だけを直す。記録は AI", async () => {
  const { chatWithTools, waits, detail, projectId } = await setupWaitTools("待つ側", "相手 A", "相手 B");
  const { call } = await chatWithTools();
  const first = await call("edit_task", { kind: "add_waits", number: 1, waits: [{ number: 2, reason: "同じ画面" }] });
  const [a] = (await detail(1)).task.waits;
  assert.match(first, /^タスク 0001「待つ側」に 0002 の完了待ちを付けました（完了待ちの印: /);
  assert.deepEqual(waitsMarkOf(first), { projectId, number: 1, waits: [{ id: a!.id, number: a!.number }] });

  const second = await call("edit_task", { kind: "add_waits", number: 1, waits: [{ number: 2, reason: "先に入る" }, { number: 3 }] });
  const b = (await detail(1)).task.waits[1]!;
  assert.deepEqual(waitsMarkOf(second), { projectId, number: 1, waits: [{ id: b.id, number: b.number }] });
  assert.match(second, /0002 の完了待ちの理由を直しました。$/);
  assert.deepEqual(await waits(1), [[2, "先に入る"], [3, null]]);
  const again = await call("edit_task", { kind: "add_waits", number: 1, waits: [{ number: 3 }] });
  assert.deepEqual([again, waitsMarkOf(again)], ["タスク 0001「待つ側」には、もう 0003 の完了待ちが付いています。", null]);
  assert.deepEqual((await detail(1)).events.flatMap((e) => (e.detail.kind === "waits_added" ? [e.actor] : [])), ["ai", "ai"]);
});

test("1 つでもだめなら、どれも変えずに理由を返す（付ける・外すとも）。外すのは番号でまとめて", async () => {
  const { chatWithTools, waits, move } = await setupWaitTools("待つ側", "相手 A", "相手 B", "取消");
  await move(4, "cancelled");
  const { call } = await chatWithTools();
  await assert.rejects(call("edit_task", { kind: "add_waits", number: 1, waits: [{ number: 2 }, { number: 4 }] }), /0004 は待てません: 取消になっています/);
  await assert.rejects(call("edit_task", { kind: "add_waits", number: 1 }), /kind: add_waits には waits が要ります/);
  assert.deepEqual(await waits(1), []);

  await call("edit_task", { kind: "add_waits", number: 1, waits: [{ number: 2 }, { number: 3 }] });
  await assert.rejects(call("edit_task", { kind: "remove_waits", number: 1, wait_numbers: [2, 9] }), /0009 の完了待ちは付いていません（どれも外していません/);
  assert.equal((await waits(1)).length, 2);
  assert.equal(await call("edit_task", { kind: "remove_waits", number: 1, wait_numbers: [2, 3] }), "タスク 0001「待つ側」から 0002・0003 の完了待ちを外しました。");
  assert.deepEqual(await waits(1), []);
});

test("共通のチャットからほかのプロジェクトのタスクに付けるときは承認を聞く。付けられない相手は、聞く前に断る", async () => {
  const { chatWithTools, waits, project, projectId, store, tools, api, detail } = await setupWaitTools("待つ側", "相手");
  const common = store.projects.create({ name: "共通", repo_path: tempDir(), provider: "claude", kind: "common" });
  const { call } = await chatWithTools(common.id);
  const add = (number: number) => call("edit_task", { kind: "add_waits", project: project.name, number: 1, waits: [{ number }] });
  await assert.rejects(add(1), /自分自身は待てません/);
  assert.equal(tools.asked.length, 0);
  tools.answer(() => ({ action: "deny", message: "やめて" }));
  await assert.rejects(add(2), /利用者が断りました: やめて/);
  assert.deepEqual([tools.asked.length, await waits(1)], [1, []]);
  tools.answer(() => ({ action: "allow" }));
  const added = await add(2);
  assert.match(added, new RegExp(`^タスク ${project.name} 0001「待つ側」に 0002 の完了待ちを付けました`));
  assert.equal(waitsMarkOf(added)?.projectId, projectId);

  // 承認を待つ間に人が外して付け直した待ちは、別の待ちなので外れない。外したとは答えない
  const save = (body: object) => api("POST /api/projects/:projectId/tasks/:number/waits", { params: { projectId, number: 1 }, body: { add: [], remove: [], reasons: [], ...body } as TaskWaitsBody });
  tools.answer(async () => {
    await save({ remove: [(await detail(1)).task.waits[0]!.id] });
    await save({ add: [{ number: 2, reason: null }] });
    return { action: "allow" };
  });
  assert.match(await call("edit_task", { kind: "remove_waits", project: project.name, number: 1, wait_numbers: [2] }), /0002 の完了待ちは、ほかで変えられたので外していません/);
  assert.deepEqual(await waits(1), [[2, null]]);
});

test("add_waits の承認: 足す相手と理由を直す相手を分けて聞く。聞いている間に人が付けた相手の理由は変えず、外した待ちは付け直さない", async () => {
  const { chatWithTools, waits, project, projectId, store, tools, api, detail, bus } = await setupWaitTools("待つ側", "前から", "新しい");
  const common = store.projects.create({ name: "共通", repo_path: tempDir(), provider: "claude", kind: "common" });
  const { call } = await chatWithTools(common.id);
  const save = (body: object) => api("POST /api/projects/:projectId/tasks/:number/waits", { params: { projectId, number: 1 }, body: { add: [], remove: [], reasons: [], ...body } as TaskWaitsBody });
  const add = (...list: { number: number; reason?: string }[]) => call("edit_task", { kind: "add_waits", project: project.name, number: 1, waits: list });
  await save({ add: [{ number: 2, reason: "人の理由" }] });
  const titles: string[] = [];
  onTestFinished(bus.subscribe((e) => void (e.type === "approval" && titles.push(e.approval.title ?? ""))));

  tools.answer(async () => {
    await save({ add: [{ number: 3, reason: "人が付けた" }], remove: [(await detail(1)).task.waits[0]!.id] });
    return { action: "allow" };
  });
  const answer = await add({ number: 2, reason: "AI の理由" }, { number: 3, reason: "AI の理由" });
  assert.match(titles.join(), /完了待ちに 0003 を足す・0002 を待つ理由を直す$/);
  assert.match(answer, /0003・0002 の完了待ちは、ほかで変えられたので変えていません/);
  assert.doesNotMatch(answer, /付けました|直しました/);
  assert.deepEqual(await waits(1), [[3, "人が付けた"]]);

  // 変えるものがなければ聞かない
  assert.match(await add({ number: 3 }, { number: 3 }), /もう 0003 の完了待ちが付いています/);
  assert.equal(titles.length, 1);

  // 聞いている間に人が理由を書き直したら（AI と同じ文でも）、変えずにそう答える
  for (const written of ["人が書き直した", "AI の理由"]) {
    tools.answer(async () => {
      await save({ reasons: [{ id: (await detail(1)).task.waits[0]!.id, reason: written }] });
      return { action: "allow" };
    });
    await save({ reasons: [{ id: (await detail(1)).task.waits[0]!.id, reason: "前の理由" }] });
    assert.match(await add({ number: 3, reason: "AI の理由" }), /^タスク .*の 0003 の完了待ちは、ほかで変えられたので変えていません/);
    assert.deepEqual(await waits(1), [[3, written]]);
  }
});

test("見え方: 一覧の行と read_task は相手の状態まで出す。文脈は「まだ・完了・取消」と理由だけなので、相手の状態が動くだけでは添え直さない", async () => {
  const { chatWithTools, contextOf, move } = await setupWaitTools("待つ側", "相手");
  const { chatId, call } = await chatWithTools();
  await call("link_chat", { number: 1 });
  await call("edit_task", { kind: "add_waits", number: 1, waits: [{ number: 2, reason: "同じ画面" }] });
  assert.match(await call("list_tasks"), /- 0001 待つ側［仕様作成・0002 の完了待ち］/);
  const read = await call("read_task", { number: 1 });
  assert.match(read, /- 完了待ち（このタスクが完了を待っているタスク）:\n {2}- 0002 相手（仕様作成） — 同じ画面\n/);
  assert.ok(read.includes(WAITS_BEFORE_MERGE));
  assert.match(read, /チャットで 1 回だけ「0002 の完了待ちです。始めますか？」と聞きます/);

  assert.match(await contextOf(chatId), / {2}- 0002（まだ） — 同じ画面\n/);
  await move(2, "impl_waiting");
  assert.doesNotMatch(await contextOf(chatId), /0002（/);
  await move(2, "cancelled");
  const cancelled = await contextOf(chatId);
  assert.match(cancelled, / {2}- 0002（取消） — 同じ画面\n/);
  assert.match(cancelled, /「待っていた 0002 は取消になりました。始めますか？」/);
});
