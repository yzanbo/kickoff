// API のテスト: 守るフォルダ（タスクの置き場・タスク候補・録音のフォルダ）は、名前の変更・移動・ゴミ箱を断り、一覧に理由を付ける
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import { RECORDING_NOTE_FOLDER } from "@shared/meetingRecording/transcript";
import { CANDIDATE_FOLDER, TASK_ROOT } from "@shared/tasks/names";
import { setup } from "@/app/core/testing/testServer";

const CANDIDATES = `${TASK_ROOT}/${CANDIDATE_FOLDER}`;

test("守るフォルダ: どの入口からも 409 で断り、中のものは動かせて消せる", async () => {
  const { api, project } = setup({ features: ["notes", "settings", "trash", "tasks", "meetingRecording"] });
  const params = { projectId: project.id };
  for (const folder of [CANDIDATES, RECORDING_NOTE_FOLDER]) assert.equal((await api("POST /api/projects/:projectId/notes", { params, body: { path: `${folder}/メモ.md` } })).status, 201);
  const list = (await api("GET /api/projects/:projectId/notes", { params })).body;
  assert.deepEqual(list.fixed.map((f) => f.path).sort(), [TASK_ROOT, CANDIDATES, RECORDING_NOTE_FOLDER].sort());
  for (const { path: folder, reason } of list.fixed) {
    const renamed = await api("POST /api/projects/:projectId/notes/move", { params, body: { from: folder, to: "別の名前" } });
    assert.equal(renamed.status, 409, folder);
    assert.equal((renamed.body as unknown as { error: string }).error, reason);
    assert.equal((await api("POST /api/projects/:projectId/notes/move", { params, body: { from: folder, to: folder, to_area: "ai_hidden" } })).status, 409, folder);
    assert.equal((await api("DELETE /api/projects/:projectId/note", { params, query: { path: folder } })).status, 409, folder);
    assert.equal(fs.existsSync(path.join(list.dir, folder)), true, folder);
  }
  assert.equal((await api("POST /api/projects/:projectId/notes/move", { params, body: { from: `${RECORDING_NOTE_FOLDER}/メモ.md`, to: "メモ.md" } })).status, 200);
  assert.equal((await api("DELETE /api/projects/:projectId/note", { params, query: { path: `${CANDIDATES}/メモ.md` } })).status, 200);
});
