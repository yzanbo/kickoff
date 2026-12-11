// API のテスト: タスクの確かめ（読む・押す・しない・合わなくなったら「済んでいます」・タスク候補の確かめ）。確かめを出す AI のツールのテストは tools.test.ts
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import type { ProposalPayload } from "@shared/tasks/types";
import { setup } from "@/app/core/testing/testServer";

function setupProposals() {
  const t = setup({ features: ["tasks"] });
  const projectId = t.project.id;
  const taskId = (number: number) => (t.k.db.prepare("SELECT id FROM tasks WHERE project_id = ? AND number = ?").get(projectId, number) as { id: number }).id;
  /** 確かめを出す（AI のツールと同じ形の行を入れる） */
  const propose = (target: { number: number } | { candidate: string }, payload: ProposalPayload): number => {
    const { kind, ...rest } = payload;
    const row = t.k.db
      .prepare("INSERT INTO task_proposals (project_id, task_id, candidate_path, kind, payload, status) VALUES (?, ?, ?, ?, ?, 'pending') RETURNING id")
      .get(projectId, "number" in target ? taskId(target.number) : null, "candidate" in target ? target.candidate : null, kind, JSON.stringify(rest)) as { id: number };
    return row.id;
  };
  const accept = (id: number, body: { cancel_reason?: string } = {}) => t.api("POST /api/projects/:projectId/task-proposals/:proposalId/accept", { params: { projectId, proposalId: id }, body });
  const reject = (id: number) => t.api("POST /api/projects/:projectId/task-proposals/:proposalId/reject", { params: { projectId, proposalId: id } });
  const detail = async (number: number) => (await t.api("GET /api/projects/:projectId/tasks/:number", { params: { projectId, number } })).body;
  const patch = (number: number, body: { state: "running" | "cancelled"; cancel_reason?: string }) => t.api("PATCH /api/projects/:projectId/tasks/:number", { params: { projectId, number }, body });
  /** ステップを 1 つ書いて実行中にしたタスク */
  const runningTask = async (name: string): Promise<number> => {
    const number = (await t.api("POST /api/projects/:projectId/tasks", { params: { projectId }, body: { name } })).body.task.number as number;
    await t.api("POST /api/projects/:projectId/tasks/:number/steps", { params: { projectId, number }, body: { text: "やる" } });
    await t.api("POST /api/projects/:projectId/tasks/:number/confirm", { params: { projectId, number } });
    await patch(number, { state: "running" });
    return number;
  };
  return { ...t, projectId, propose, accept, reject, detail, patch, runningTask };
}

test("確かめを押すと状態が変わり、記録に残る。［しない］で閉じたものも記録に残る。合わなくなった確かめは「済んでいます」", async () => {
  const { api, projectId, propose, accept, reject, detail, runningTask } = setupProposals();
  const n = await runningTask("完了にする");
  const done = propose({ number: n }, { kind: "done" });
  assert.equal((await api("GET /api/projects/:projectId/tasks", { params: { projectId } })).body.tasks[0].pending_proposals, 1);
  const accepted = await accept(done);
  assert.equal(accepted.status, 200);
  assert.equal(accepted.body.status, "accepted");
  assert.equal((await detail(n)).task.state, "done");
  // もう一度押しても「済んでいます」
  assert.equal((await accept(done)).status, 409);

  const restore = propose({ number: n }, { kind: "restore" });
  assert.equal((await reject(restore)).body.status, "rejected");
  assert.equal((await detail(n)).task.state, "done");
  const results = (await detail(n)).events.flatMap((e: { detail: { kind: string; proposal?: string; result?: string } }) => (e.detail.kind === "proposal" ? [`${e.detail.proposal}:${e.detail.result}`] : []));
  assert.deepEqual(results, ["done:accepted", "restore:rejected"]);

  // 完了のタスクには取消の確かめは合わない（押すと「済んでいます」になり、押せない扱いで残る）
  const cancel = propose({ number: n }, { kind: "cancel", reason: "下書き" });
  assert.equal((await accept(cancel)).status, 409);
  assert.equal((await detail(n)).proposals.find((p: { id: number }) => p.id === cancel)?.status, "stale");
});

test("人が先に状態を変えると、合わなくなったまだ押されていない確かめは「済んでいます」になる。取消の確かめは理由の下書きを使い、空の理由では押せない", async () => {
  const { propose, accept, detail, patch, runningTask } = setupProposals();
  const n = await runningTask("先に変える");
  const done = propose({ number: n }, { kind: "done" });
  await patch(n, { state: "cancelled", cancel_reason: "人が先に取消" });
  assert.equal((await detail(n)).proposals.find((p: { id: number }) => p.id === done)?.status, "stale");

  const m = await runningTask("取消の確かめ");
  const cancel = propose({ number: m }, { kind: "cancel", reason: "AI の下書き" });
  assert.equal((await accept(cancel, { cancel_reason: "  " })).status, 400);
  assert.equal((await accept(cancel)).status, 200);
  const after = await detail(m);
  assert.equal(after.task.state, "cancelled");
  assert.equal(after.task.cancel_reason, "AI の下書き");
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
  fs.rmSync(path.join(noteFake.defaultDir, project.name, "タスク", "タスク候補", "消える.md"));
  assert.equal((await accept(vanishing)).status, 409);
});

test("確かめを読む: 1 つの確かめは ID で（済んだものも・プロジェクトを指さずに）、まだ押されていないものはプロジェクトごとに（タスク候補の分も）。ないものは 404", async () => {
  const { api, projectId, propose, accept, runningTask } = setupProposals();
  const n = await runningTask("読む");
  await api("POST /api/projects/:projectId/candidates", { params: { projectId }, body: { title: "候補" } });
  const done = propose({ number: n }, { kind: "done" });
  const candidate = propose({ candidate: "候補.md" }, { kind: "candidate_cancel", reason: "下書き" });
  const one = await api("GET /api/task-proposals/:proposalId", { params: { proposalId: done } });
  assert.equal(one.status, 200);
  assert.deepEqual([one.body.project_id, one.body.task_number, one.body.payload.kind, one.body.status], [projectId, n, "done", "pending"]);
  const listed = async () => (await api("GET /api/projects/:projectId/task-proposals", { params: { projectId } })).body.map((p: { id: number }) => p.id);
  assert.deepEqual(await listed(), [done, candidate]);

  // 押したあとも ID で読め（済んだことが分かる）、まだ押されていない一覧からは外れる
  await accept(done);
  assert.equal((await api("GET /api/task-proposals/:proposalId", { params: { proposalId: done } })).body.status, "accepted");
  assert.deepEqual(await listed(), [candidate]);
  assert.equal((await api("GET /api/task-proposals/:proposalId", { params: { proposalId: 999_999 } })).status, 404);
});
