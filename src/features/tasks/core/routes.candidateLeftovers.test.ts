// API のテスト: 外で消えたタスク候補の残り（状態の行・記録・まだ押されていない確かめ）を、同じパスに Kickoff の操作で来た候補が引き継がない
// （作る・タスク候補のフォルダの外から動かし入れる・タスク候補の中で動かす・ほかのプロジェクトから運ぶ）。外で消しただけでは消さない
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import type { CandidateItem, TaskBoard } from "@shared/tasks/types";
import { manualClock } from "@/foundation/core/testing/manualClock";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { setup } from "@/app/core/testing/testServer";

/** タスクの機能ともう 1 つのプロジェクトを用意し、タスク候補とノートの操作・確かめを出す・外で消すを返す */
function setupLeftovers() {
  const clock = manualClock();
  const t = setup({ features: ["tasks", "workplaceMove"], clock });
  const other = t.store.projects.create({ name: "もう 1 つ", repo_path: tempDir(), provider: "claude" });
  const add = async (projectId: number, title: string, heading?: string) => (await t.api("POST /api/projects/:projectId/candidates", { params: { projectId }, body: { title, heading } })).body as CandidateItem;
  const setState = (projectId: number, file: string, state: "done" | "cancelled", cancel_reason?: string) =>
    t.api("PATCH /api/projects/:projectId/candidates", { params: { projectId }, body: { path: file, state, cancel_reason } });
  const itemOf = async (projectId: number, rel: string) => ((await t.api("GET /api/projects/:projectId/tasks", { params: { projectId } })).body as TaskBoard).candidates.find((i) => i.path === rel);
  const createNote = (projectId: number, file: string, dir = false) => t.api("POST /api/projects/:projectId/notes", { params: { projectId }, body: { path: file, dir } });
  const moveNote = (projectId: number, from: string, to: string, toProjectId = projectId) =>
    t.api("POST /api/projects/:projectId/notes/move", { params: { projectId }, body: { from, to, to_project_id: toProjectId } });
  /** 候補の確かめを出す（AI のツールと同じ形の行を入れる） */
  const propose = (projectId: number, candidatePath: string): number =>
    (t.k.db.prepare("INSERT INTO task_proposals (project_id, task_id, candidate_path, kind, payload, status) VALUES (?, NULL, ?, 'candidate_done', '{}', 'pending') RETURNING id").get(projectId, candidatePath) as { id: number }).id;
  const proposalOf = async (id: number) => (await t.api("GET /api/task-proposals/:proposalId", { params: { proposalId: id } })).body as { status: string; candidate_path: string };
  /** タスク候補のフォルダ */
  const candidateDir = async (projectId: number) => path.join((await t.api("GET /api/projects/:projectId/notes", { params: { projectId } })).body.dir as string, "_tasks", "_candidates");
  /** タスク候補のもの（ファイル・フォルダ）を Kickoff の外で消す */
  const removeOutside = async (projectId: number, rel: string) => fs.rmSync(path.join(await candidateDir(projectId), rel), { recursive: true });
  /** 外で消える前の候補（入れた記録・完了の状態の行・まだ押されていない確かめ）を作って消し、記録の ID と確かめの ID を返す */
  const leaveLeftover = async (projectId: number, title: string, heading?: string) => {
    const rel = heading ? `${heading}/${title}.md` : `${title}.md`;
    const added = await add(projectId, title, heading);
    await setState(projectId, rel, "cancelled", "前の理由");
    const proposal = propose(projectId, rel);
    await removeOutside(projectId, heading ?? rel);
    await clock.advance(1000);
    return { eventIds: added.events.map((e) => e.id), proposal };
  };
  const stateOf = (item: CandidateItem | undefined) => item && [item.state, item.cancel_reason];
  return { ...t, clock, other, add, setState, itemOf, createNote, moveNote, propose, proposalOf, candidateDir, leaveLeftover, stateOf };
}

test("外で消しただけでは残りを消さない。同じパスにノートの一覧で作ると、状態の行・記録・確かめを引き継がない（フォルダを作ればその中も）", async () => {
  const { project, createNote, itemOf, candidateDir, leaveLeftover, proposalOf, stateOf } = setupLeftovers();
  const old = await leaveLeftover(project.id, "候補");
  assert.equal(await itemOf(project.id, "候補.md"), undefined);
  assert.equal((await proposalOf(old.proposal)).status, "pending");
  // 外で同じ名前に置き直したもの（Kickoff の操作でない）は、前の候補の状態のまま
  fs.writeFileSync(path.join(await candidateDir(project.id), "候補.md"), "");
  assert.deepEqual(stateOf(await itemOf(project.id, "候補.md")), ["cancelled", "前の理由"]);
  fs.rmSync(path.join(await candidateDir(project.id), "候補.md"));

  assert.equal((await createNote(project.id, "_tasks/_candidates/候補.md")).status, 201);
  const created = await itemOf(project.id, "候補.md");
  assert.deepEqual(stateOf(created), ["open", null]);
  assert.ok(created?.events.every((e) => !old.eventIds.includes(e.id)));
  assert.equal((await proposalOf(old.proposal)).status, "stale");

  // フォルダを作ったときは、その中の残りも引き継がない（あとで外から置いた候補も、前の状態・記録にならない）
  const inFolder = await leaveLeftover(project.id, "中の候補", "見出し");
  assert.equal((await createNote(project.id, "_tasks/_candidates/見出し", true)).status, 201);
  assert.equal((await proposalOf(inFolder.proposal)).status, "stale");
  fs.writeFileSync(path.join(await candidateDir(project.id), "見出し", "中の候補.md"), "");
  const placed = await itemOf(project.id, "見出し/中の候補.md");
  assert.deepEqual(stateOf(placed), ["open", null]);
  assert.deepEqual(placed?.events, []);
});

test("タスク候補の中で動かすと、行き先の残りは消し、動いた候補自身の状態の行・記録・確かめは付いていく（見出しのフォルダごとでも）", async () => {
  const { project, add, setState, itemOf, moveNote, propose, proposalOf, leaveLeftover, stateOf } = setupLeftovers();
  const old = await leaveLeftover(project.id, "行き先");
  const mover = await add(project.id, "動かす");
  await setState(project.id, "動かす.md", "done");
  const own = propose(project.id, "動かす.md");
  assert.equal((await moveNote(project.id, "_tasks/_candidates/動かす.md", "_tasks/_candidates/行き先.md")).status, 200);
  const moved = await itemOf(project.id, "行き先.md");
  assert.deepEqual(stateOf(moved), ["done", null]);
  assert.equal(moved?.events[0]?.id, mover.events[0]?.id);
  assert.ok(moved?.events.every((e) => !old.eventIds.includes(e.id)));
  assert.equal((await proposalOf(old.proposal)).status, "stale");
  assert.deepEqual(await proposalOf(own).then((p) => [p.status, p.candidate_path]), ["pending", "行き先.md"]);

  // 見出しのフォルダごと: 行き先の見出しにあった残りは消し、動いた見出しの中の候補の状態は付いていく
  const oldInFolder = await leaveLeftover(project.id, "案", "新");
  await add(project.id, "案", "旧");
  await setState(project.id, "旧/案.md", "done");
  assert.equal((await moveNote(project.id, "_tasks/_candidates/旧", "_tasks/_candidates/新")).status, 200);
  const inFolder = await itemOf(project.id, "新/案.md");
  assert.deepEqual(stateOf(inFolder), ["done", null]);
  assert.deepEqual(inFolder?.events[0]?.detail, { kind: "added", path: "旧/案.md" });
  assert.ok(inFolder?.events.every((e) => !oldInFolder.eventIds.includes(e.id)));
  assert.equal((await proposalOf(oldInFolder.proposal)).status, "stale");
});

test("タスク候補のフォルダの外から動かし入れると、そのパスの残り（状態の行・記録・確かめ）を引き継がない", async () => {
  const { project, createNote, moveNote, itemOf, leaveLeftover, proposalOf, stateOf } = setupLeftovers();
  const old = await leaveLeftover(project.id, "メモから");
  await createNote(project.id, "メモ/メモから.md");
  assert.equal((await moveNote(project.id, "メモ/メモから.md", "_tasks/_candidates/メモから.md")).status, 200);
  const moved = await itemOf(project.id, "メモから.md");
  assert.deepEqual(stateOf(moved), ["open", null]);
  assert.ok(moved?.events.every((e) => !old.eventIds.includes(e.id)));
  assert.equal((await proposalOf(old.proposal)).status, "stale");
});

test("ほかのプロジェクトから運ぶと、行き先の残りを引き継がない（動く候補に状態の行がないときも・タスク候補のフォルダの外から来たときも）", async () => {
  const { project, other, add, createNote, moveNote, itemOf, leaveLeftover, proposalOf, stateOf } = setupLeftovers();
  const old = await leaveLeftover(other.id, "運ぶ");
  const mover = await add(project.id, "運ぶ");
  assert.equal((await moveNote(project.id, "_tasks/_candidates/運ぶ.md", "_tasks/_candidates/運ぶ.md", other.id)).status, 200);
  const carried = await itemOf(other.id, "運ぶ.md");
  assert.deepEqual(stateOf(carried), ["open", null]);
  assert.deepEqual(carried?.events.map((e) => [e.actor, e.created_at, e.detail]), mover.events.map((e) => [e.actor, e.created_at, e.detail]));
  assert.ok(carried?.events.every((e) => !old.eventIds.includes(e.id)));
  assert.equal((await proposalOf(old.proposal)).status, "stale");

  const outside = await leaveLeftover(other.id, "外から");
  await createNote(project.id, "メモ/外から.md");
  assert.equal((await moveNote(project.id, "メモ/外から.md", "_tasks/_candidates/外から.md", other.id)).status, 200);
  assert.deepEqual(stateOf(await itemOf(other.id, "外から.md")), ["open", null]);
  assert.equal((await proposalOf(outside.proposal)).status, "stale");
});
