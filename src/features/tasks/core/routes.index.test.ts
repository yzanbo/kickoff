// API のテスト: 全プロジェクトのタスク（⌘K の行。番号の付いたタスクだけを、プロジェクト・番号の順に、名前と状態つきで返す）
import assert from "node:assert/strict";
import { test } from "vitest";
import type { TaskIndexEntry } from "@shared/tasks/types";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { setup } from "@/app/core/testing/testServer";

/** タスクの機能と、もう 1 つのプロジェクトを用意したコア */
function setupIndex() {
  const t = setup({ features: ["tasks"] });
  const other = t.store.projects.create({ name: "もう 1 つ", repo_path: tempDir(), provider: "claude" });
  const create = (projectId: number, name: string) => t.api("POST /api/projects/:projectId/tasks", { params: { projectId }, body: { name } });
  const index = async (): Promise<TaskIndexEntry[]> => (await t.api("GET /api/tasks")).body;
  return { ...t, other, create, index };
}

test("全プロジェクトのタスク: どのプロジェクトのタスクも、プロジェクト・番号の順に番号・名前・状態つきで返す（タスク候補は入れない）", async () => {
  const { api, project, other, create, index } = setupIndex();
  assert.deepEqual(await index(), []);
  // 作った順と返す順を変える（あとから作ったほうのプロジェクトのタスクを先に作る）
  assert.equal((await create(other.id, "よそのタスク")).status, 201);
  assert.equal((await create(project.id, "はじめ")).status, 201);
  assert.equal((await create(project.id, "つぎ")).status, 201);
  await api("POST /api/projects/:projectId/candidates", { params: { projectId: project.id }, body: { title: "まだ候補" } });
  assert.deepEqual(await index(), [
    { project_id: project.id, number: 1, name: "はじめ", state: "spec_writing" },
    { project_id: project.id, number: 2, name: "つぎ", state: "spec_writing" },
    { project_id: other.id, number: 1, name: "よそのタスク", state: "spec_writing" },
  ]);
});

test("全プロジェクトのタスク: 名前の変更・状態の移動はそのまま出し、消したタスクは出さない", async () => {
  const { api, project, create, index } = setupIndex();
  await create(project.id, "前の名前");
  await create(project.id, "消すもの");
  const renamed = await api("PATCH /api/projects/:projectId/tasks/:number", { params: { projectId: project.id, number: 1 }, body: { name: "新しい名前" } });
  assert.equal(renamed.status, 200);
  const cancelled = await api("PATCH /api/projects/:projectId/tasks/:number", { params: { projectId: project.id, number: 1 }, body: { state: "cancelled", via: "menu", cancel_reason: "やめた" } });
  assert.equal(cancelled.status, 200);
  assert.equal((await api("DELETE /api/projects/:projectId/tasks/:number", { params: { projectId: project.id, number: 2 } })).status, 204);
  assert.deepEqual(await index(), [{ project_id: project.id, number: 1, name: "新しい名前", state: "cancelled" }]);
});
