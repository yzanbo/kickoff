// API のテスト: タスクの確かめ（読む・押す・しない・合わなくなったら「済んでいます」・なくした種類は押しても動かさない・タスク候補の確かめ）。
// 確かめを出す AI のツールのテストは tools.proposals.test.ts
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import type { TaskState } from "@shared/chat/chatTask";
import type { ProposalPayload, TaskDetail, TaskMoveVia } from "@shared/tasks/types";
import { errorOf, setup } from "@/app/core/testing/testServer";

function setupProposals() {
  const t = setup({ features: ["tasks"] });
  const projectId = t.project.id;
  const taskId = (number: number) => (t.k.db.prepare("SELECT id FROM tasks WHERE project_id = ? AND number = ?").get(projectId, number) as { id: number }).id;
  /** 確かめを出す（AI のツールと同じ形の行を入れる。なくした種類は前に出したものの形） */
  const propose = (target: { number: number } | { candidate: string }, payload: ProposalPayload): number => {
    const { kind, ...rest } = payload;
    const row = t.k.db
      .prepare("INSERT INTO task_proposals (project_id, task_id, candidate_path, kind, payload, status) VALUES (?, ?, ?, ?, ?, 'pending') RETURNING id")
      .get(projectId, "number" in target ? taskId(target.number) : null, "candidate" in target ? target.candidate : null, kind, JSON.stringify(rest)) as { id: number };
    return row.id;
  };
  const accept = (id: number, body: { cancel_reason?: string } = {}) => t.api("POST /api/projects/:projectId/task-proposals/:proposalId/accept", { params: { projectId, proposalId: id }, body });
  const reject = (id: number) => t.api("POST /api/projects/:projectId/task-proposals/:proposalId/reject", { params: { projectId, proposalId: id } });
  const detail = async (number: number) => (await t.api("GET /api/projects/:projectId/tasks/:number", { params: { projectId, number } })).body as TaskDetail;
  const patch = (number: number, body: { state: TaskState; via: TaskMoveVia; cancel_reason?: string }) => t.api("PATCH /api/projects/:projectId/tasks/:number", { params: { projectId, number }, body });
  const create = async (name: string): Promise<number> => (await t.api("POST /api/projects/:projectId/tasks", { params: { projectId }, body: { name } })).body.task.number as number;
  /** ステップを 1 つ書いて実装中にしたタスク */
  const implementingTask = async (name: string): Promise<number> => {
    const number = await create(name);
    await t.api("POST /api/projects/:projectId/tasks/:number/steps", { params: { projectId, number }, body: { text: "やる" } });
    await patch(number, { state: "impl_waiting", via: "menu" });
    await patch(number, { state: "implementing", via: "start" });
    return number;
  };
  /** タスクにつないだチャット */
  const linkedChat = async (number: number, title: string): Promise<number> => {
    const chat = t.store.chats.create({ project_id: projectId, provider: "claude", title, status: "completed" });
    await t.api("POST /api/projects/:projectId/tasks/:number/chats", { params: { projectId, number }, body: { chat_id: chat.id } });
    return chat.id;
  };
  /** 確かめを押した・閉じた記録（「種類:結果」。古い順） */
  const results = async (number: number) => (await detail(number)).events.flatMap((e) => (e.detail.kind === "proposal" ? [`${e.detail.proposal}:${e.detail.result}`] : []));
  return { ...t, projectId, propose, accept, reject, detail, patch, create, implementingTask, linkedChat, results };
}

test("つなぎ替えの確かめを押すとつなぎ替わり、記録に残る。［しない］で閉じたものも記録に残る。押したものは「済んでいます」", async () => {
  const { api, projectId, propose, accept, reject, detail, create, linkedChat, results } = setupProposals();
  const a = await create("前");
  const b = await create("後");
  const chatId = await linkedChat(a, "続き");
  const relink = propose({ number: b }, { kind: "relink_chat", chat_id: chatId });
  const pendingOf = async (number: number) => (await api("GET /api/projects/:projectId/tasks", { params: { projectId } })).body.tasks.find((x: { number: number }) => x.number === number)?.pending_proposals;
  assert.equal(await pendingOf(b), 1);
  const accepted = await accept(relink);
  assert.equal(accepted.status, 200);
  assert.equal(accepted.body.status, "accepted");
  assert.deepEqual([(await detail(a)).chats.length, (await detail(b)).chats.map((c) => c.id)], [0, [chatId]]);
  assert.equal(await pendingOf(b), 0);
  // もう一度押しても「済んでいます」
  assert.equal((await accept(relink)).status, 409);

  const back = propose({ number: a }, { kind: "relink_chat", chat_id: chatId });
  assert.equal((await reject(back)).body.status, "rejected");
  assert.deepEqual((await detail(b)).chats.map((c) => c.id), [chatId]);
  assert.deepEqual([await results(b), await results(a)], [["relink_chat:accepted"], ["relink_chat:rejected"]]);
});

test("なくした種類（実装待ち・完了・取消・戻す・ステップを変える）の前に出した確かめは、押しても何も変えずに「済んでいます」になり、記録にも残さない", async () => {
  const { propose, accept, detail, patch, create, implementingTask, results } = setupProposals();
  const n = await implementingTask("実装");
  const step = (await detail(n)).steps[0].id;
  const pressed = async (number: number, payload: ProposalPayload, body: { cancel_reason?: string } = {}) => {
    const id = propose({ number }, payload);
    const res = await accept(id, body);
    assert.deepEqual([res.status, errorOf(res)], [409, "済んでいます"], payload.kind);
    const p = (await detail(number)).proposals.find((x) => x.id === id);
    assert.deepEqual([p?.status, typeof p?.resolved_at], ["stale", "string"], payload.kind);
  };
  await pressed(n, { kind: "done" });
  await pressed(n, { kind: "cancel", reason: "AI の下書き" }, { cancel_reason: "やめる" });
  await pressed(n, { kind: "edit_steps", remove: [step], replace: [{ id: step, text: "書き換える" }] });
  const after = await detail(n);
  assert.deepEqual([after.task.state, after.task.cancel_reason, after.steps.map((x) => x.text)], ["implementing", null, ["やる"]]);

  // 実装待ちにする確かめは仕様作成のタスクに、戻す確かめは取消のタスクに出していたもの（どちらも移さない）
  const m = await create("仕様");
  await pressed(m, { kind: "confirm_steps" });
  assert.equal((await detail(m)).task.state, "spec_writing");
  await patch(m, { state: "cancelled", via: "menu" });
  await pressed(m, { kind: "restore" });
  assert.equal((await detail(m)).task.state, "cancelled");
  assert.deepEqual([await results(n), await results(m)], [[], []]);
});

test("人が状態を移すと、まだ押されていない、なくした種類の確かめと合わなくなった確かめは「済んでいます」になる（つなぎ替えは残る）", async () => {
  const { propose, detail, patch, create, implementingTask, linkedChat } = setupProposals();
  const n = await implementingTask("移す");
  const chatId = await linkedChat(await create("ほか"), "続き");
  const ids = [propose({ number: n }, { kind: "done" }), propose({ number: n }, { kind: "edit_steps", remove: [1], replace: [] }), propose({ number: n }, { kind: "relink_chat", chat_id: chatId })];
  await patch(n, { state: "impl_review_waiting", via: "menu" });
  const statusOf = async (id: number) => (await detail(n)).proposals.find((p) => p.id === id)?.status;
  assert.deepEqual(await Promise.all(ids.map(statusOf)), ["stale", "stale", "pending"]);
});

test("タスク候補の確かめ: 押すと完了・取消になる（取消は直した理由で）。候補が消えていたら押せない", async () => {
  const { api, projectId, project, noteFake, propose, accept } = setupProposals();
  await api("POST /api/projects/:projectId/candidates", { params: { projectId }, body: { title: "小さな直し" } });
  await api("POST /api/projects/:projectId/candidates", { params: { projectId }, body: { title: "やめる" } });
  assert.equal((await accept(propose({ candidate: "小さな直し.md" }, { kind: "candidate_done" }))).status, 200);
  assert.equal((await accept(propose({ candidate: "やめる.md" }, { kind: "candidate_cancel", reason: "下書き" }), { cancel_reason: "直した理由" })).status, 200);
  const candidates = (await api("GET /api/projects/:projectId/tasks", { params: { projectId } })).body.candidates;
  assert.deepEqual(
    candidates.map((i: { name: string; state: string; cancel_reason: string | null }) => [i.name, i.state, i.cancel_reason]),
    [
      ["やめる", "cancelled", "直した理由"],
      ["小さな直し", "done", null],
    ],
  );

  // 外で消えた候補の確かめは押せない（「済んでいます」）
  await api("POST /api/projects/:projectId/candidates", { params: { projectId }, body: { title: "消える" } });
  const vanishing = propose({ candidate: "消える.md" }, { kind: "candidate_done" });
  fs.rmSync(path.join(noteFake.defaultDir, project.name, "_tasks", "_candidates", "消える.md"));
  assert.equal((await accept(vanishing)).status, 409);
});

test("確かめを読む: 1 つの確かめは ID で（済んだものも・プロジェクトを指さずに）、まだ押されていないものはプロジェクトごとに（タスク候補の分も）。ないものは 404", async () => {
  const { api, projectId, propose, reject, create, linkedChat } = setupProposals();
  const n = await create("読む");
  const chatId = await linkedChat(await create("ほか"), "続き");
  await api("POST /api/projects/:projectId/candidates", { params: { projectId }, body: { title: "候補" } });
  const relink = propose({ number: n }, { kind: "relink_chat", chat_id: chatId });
  const candidate = propose({ candidate: "候補.md" }, { kind: "candidate_cancel", reason: "下書き" });
  const one = await api("GET /api/task-proposals/:proposalId", { params: { proposalId: relink } });
  assert.equal(one.status, 200);
  assert.deepEqual([one.body.project_id, one.body.task_number, one.body.payload.kind, one.body.status], [projectId, n, "relink_chat", "pending"]);
  const listed = async () => (await api("GET /api/projects/:projectId/task-proposals", { params: { projectId } })).body.map((p: { id: number }) => p.id);
  assert.deepEqual(await listed(), [relink, candidate]);

  // 閉じたあとも ID で読め（済んだことが分かる）、まだ押されていない一覧からは外れる
  await reject(relink);
  assert.equal((await api("GET /api/task-proposals/:proposalId", { params: { proposalId: relink } })).body.status, "rejected");
  assert.deepEqual(await listed(), [candidate]);
  assert.equal((await api("GET /api/task-proposals/:proposalId", { params: { proposalId: 999_999 } })).status, 404);
});
