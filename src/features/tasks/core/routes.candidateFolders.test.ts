// API と AI のツールのテスト: タスク候補の中のフォルダ（見出し）を作る・名前を変える（中の候補と記録が付いていく）・中の候補ごとゴミ箱へ入れる
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import type { CandidateItem, TaskBoard } from "@shared/tasks/types";
import { sendAndWait } from "@/features/chat/core/testing";
import { setup, watchTools } from "@/app/core/testing/testServer";

/** タスクの機能だけを組み立て、フォルダの操作と、チャットから AI のツールを呼ぶ形を返す */
function setupFolders() {
  const t = setup({ features: ["tasks"] });
  const projectId = t.project.id;
  const candidateDir = path.join(t.noteFake.defaultDir, t.project.name, "タスク", "タスク候補");
  const addFolder = (heading: string) => t.api("POST /api/projects/:projectId/candidate-folders", { params: { projectId }, body: { heading } });
  const renameFolder = (heading: string, name: string) => t.api("PATCH /api/projects/:projectId/candidate-folders", { params: { projectId }, body: { heading, name } });
  const add = async (title: string, heading?: string) => (await t.api("POST /api/projects/:projectId/candidates", { params: { projectId }, body: { title, heading } })).body as CandidateItem;
  const board = async () => (await t.api("GET /api/projects/:projectId/tasks", { params: { projectId } })).body as TaskBoard;
  const tools = watchTools(t, t.mcpTools);
  const chatWithTools = async () => {
    await sendAndWait(t, { projectId, text: "x" });
    const servers = tools.lastTools();
    return (name: string, args: Record<string, unknown> = {}) => tools.call(name, args, servers);
  };
  return { ...t, projectId, candidateDir, addFolder, renameFolder, add, board, chatWithTools };
}

test("フォルダを作る: 空でも一覧に出し、使えない文字は置き換える。同じ名前は 409・空の名前は 400", async () => {
  const { addFolder, board, candidateDir } = setupFolders();
  const made = await addFolder("設計/画面:案");
  assert.equal(made.status, 201);
  assert.deepEqual(made.body, { heading: "設計/画面-案" });
  assert.equal(fs.statSync(path.join(candidateDir, "設計", "画面-案")).isDirectory(), true);
  assert.deepEqual((await board()).candidate_headings, ["設計", "設計/画面-案"]);
  assert.equal((await addFolder("設計")).status, 409);
  assert.equal((await addFolder(" / ")).status, 400);
});

test("フォルダの名前を変える: 同じ親の中のまま変え、中の候補と記録が付いていく。ないフォルダは 404・同じ名前があれば 409", async () => {
  const { addFolder, renameFolder, add, board } = setupFolders();
  await add("案", "設計/画面");
  await addFolder("設計/別");
  const renamed = await renameFolder("設計/画面", "見た目");
  assert.equal(renamed.status, 200);
  assert.deepEqual(renamed.body, { heading: "設計/見た目" });
  const item = (await board()).candidates.find((i) => i.path === "設計/見た目/案.md");
  assert.deepEqual(
    item?.events.map((e) => [e.actor, e.detail.kind]),
    [
      ["user", "added"],
      ["user", "moved"],
    ],
  );
  assert.deepEqual((await renameFolder("設計/見た目", "見た目")).body, { heading: "設計/見た目" });
  assert.equal((await renameFolder("ない", "x")).status, 404);
  assert.equal((await renameFolder("設計/見た目", "別")).status, 409);
});

test("edit_candidate のフォルダの操作: 作る・名前を変える・中の候補ごとゴミ箱へ（記録は AI。ないフォルダは断る）", async () => {
  const { add, board, candidateDir, chatWithTools } = setupFolders();
  const call = await chatWithTools();
  assert.match(await call("edit_candidate", { kind: "add_folder", heading: "整理" }), /タスク候補のフォルダ「整理」を作りました/);
  await add("候補", "整理");
  await assert.rejects(call("edit_candidate", { kind: "rename_folder", heading: "整理" }), /name が要ります/);
  assert.match(await call("edit_candidate", { kind: "rename_folder", heading: "整理", name: "あとで" }), /「整理」を「あとで」に変えました/);
  assert.deepEqual(
    (await board()).candidates.find((i) => i.path === "あとで/候補.md")?.events.map((e) => e.actor),
    ["user", "ai"],
  );
  await assert.rejects(call("edit_candidate", { kind: "trash_folder", heading: "ない" }), /「ない」はありません/);
  assert.match(await call("edit_candidate", { kind: "trash_folder", heading: "あとで" }), /中の候補ごと Kickoff のゴミ箱へ入れました/);
  assert.equal(fs.existsSync(path.join(candidateDir, "あとで")), false);
  const after = await board();
  assert.deepEqual([after.candidates, after.candidate_headings], [[], []]);
});
