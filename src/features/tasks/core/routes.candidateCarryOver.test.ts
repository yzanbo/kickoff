// API のテスト: 前の呼び名の置き場（タスク/受け箱/）を、読み直すときに タスク/タスク候補/ へ引き継ぐ（候補・見出し・控え・状態・確かめ・ノートのチャットごと）。
// 新しい置き場がもうあれば上書きせずに中のものを足す。途中で止まっても、次に流せば続きから進む（candidateCarryOver.ts）
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import type { Project } from "@shared/projects/types";
import type { TaskBoard } from "@shared/tasks/types";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { setup } from "@/app/core/testing/testServer";
import { carryOverLegacyCandidates } from "./candidateCarryOver";

function setupCarryOver() {
  const t = setup({ features: ["tasks"] });
  const projectId = t.project.id;
  const root = path.join(t.noteFake.defaultDir, t.project.name, "タスク");
  const legacy = path.join(root, "受け箱");
  const current = path.join(root, "タスク候補");
  /** 置き場の中にファイルを書く（途中のフォルダも作る） */
  const write = (file: string, text = "") => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
  };
  const board = async () => (await t.api("GET /api/projects/:projectId/tasks", { params: { projectId } })).body as TaskBoard;
  return { ...t, projectId, root, legacy, current, write, board };
}

/** フォルダの中のもの（相対パス。フォルダは末尾に「/」） */
function listTree(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  return (fs.readdirSync(dir, { recursive: true, withFileTypes: true }) as fs.Dirent[])
    .map((e) => path.relative(dir, path.join(e.parentPath, e.name)) + (e.isDirectory() ? "/" : ""))
    .sort();
}

test("新しい置き場がなければ、前の置き場をフォルダごと引き継ぐ（状態・確かめ・ノートのチャットはそのまま当たり、控えは新しい名前に）", async () => {
  const { k, store, projectId, legacy, current, write, board } = setupCarryOver();
  write(path.join(legacy, "やめた.md"));
  write(path.join(legacy, "見出し", "案.md"), "本文");
  write(path.join(legacy, ".kickoff-inbox.json"), "{}");
  k.db.prepare("INSERT INTO candidate_items (project_id, path, state, cancel_reason) VALUES (?, 'やめた.md', 'cancelled', '重複')").run(projectId);
  k.db.prepare("INSERT INTO task_proposals (project_id, candidate_path, kind, payload, status) VALUES (?, '見出し/案.md', 'candidate_done', '{}', 'pending')").run(projectId);
  const chat = store.chats.create({ project_id: projectId, provider: "claude", title: "案のチャット", status: "completed", note_path: "タスク/受け箱/見出し/案.md" });

  const { candidates, candidate_headings } = await board();
  assert.equal(fs.existsSync(legacy), false);
  assert.deepEqual(listTree(current), [".kickoff-candidate.json", "やめた.md", "見出し/", "見出し/案.md"]);
  assert.equal(fs.readFileSync(path.join(current, "見出し", "案.md"), "utf8"), "本文");
  assert.deepEqual(candidate_headings, ["見出し"]);
  assert.deepEqual(
    candidates.map((c) => [c.path, c.state, c.cancel_reason, c.pending_proposals]),
    [
      ["見出し/案.md", "open", null, 1],
      ["やめた.md", "cancelled", "重複", 0],
    ],
  );
  assert.equal(store.chats.get(chat.id)?.note_path, "タスク/タスク候補/見出し/案.md");
});

test("新しい置き場がもうあれば、ないものだけを足し、同じ名前のファイルは前の置き場に残す（同じ名前の見出しは中へ入って足す）", async () => {
  const { legacy, current, write, board } = setupCarryOver();
  write(path.join(current, "同じ.md"), "新しい");
  write(path.join(current, "見出し", "別.md"));
  write(path.join(current, ".kickoff-candidate.json"), '{"new":true}');
  write(path.join(legacy, "同じ.md"), "前の");
  write(path.join(legacy, "だけ.md"));
  write(path.join(legacy, "見出し", "中.md"));
  write(path.join(legacy, ".kickoff-inbox.json"), "{}");

  const { candidates } = await board();
  assert.deepEqual(listTree(current), [".kickoff-candidate.json", "だけ.md", "同じ.md", "見出し/", "見出し/中.md", "見出し/別.md"]);
  assert.equal(fs.readFileSync(path.join(current, "同じ.md"), "utf8"), "新しい");
  assert.equal(fs.readFileSync(path.join(current, ".kickoff-candidate.json"), "utf8"), '{"new":true}');
  // 残したものだけが前の置き場に残る（控えは新しいほうが正なので消す）
  assert.deepEqual(listTree(legacy), ["同じ.md"]);
  assert.equal(fs.readFileSync(path.join(legacy, "同じ.md"), "utf8"), "前の");
  assert.deepEqual(candidates.map((c) => c.path).sort(), ["だけ.md", "同じ.md", "見出し/中.md", "見出し/別.md"]);
});

test("途中で止まっても、流し直すと続きから引き継ぎ、何もなくさない", async () => {
  const notesDir = tempDir();
  const root = path.join(notesDir, "タスク");
  const legacy = path.join(root, "受け箱");
  const current = path.join(root, "タスク候補");
  for (const rel of ["a.md", "b.md", "見出し/c.md"]) {
    fs.mkdirSync(path.dirname(path.join(legacy, rel)), { recursive: true });
    fs.writeFileSync(path.join(legacy, rel), rel);
  }
  fs.mkdirSync(current);
  const project = { id: 1 } as Project;
  // ノートの操作の代わり（ノートのフォルダからの相対パスのまま動かす）
  const rename = (from: string, to: string) => fs.promises.rename(path.join(notesDir, from), path.join(notesDir, to));
  let moves = 0;
  const stopping = {
    move: async (_project: Project, from: string, to: string) => {
      if (moves++ === 1) throw new Error("止まった");
      await rename(from, to);
    },
  };
  await assert.rejects(carryOverLegacyCandidates(stopping, project, root), /止まった/);
  const done = { move: (_project: Project, from: string, to: string) => rename(from, to) };
  await carryOverLegacyCandidates(done, project, root);
  await carryOverLegacyCandidates(done, project, root);
  assert.equal(fs.existsSync(legacy), false);
  assert.deepEqual(listTree(current), ["a.md", "b.md", "見出し/", "見出し/c.md"]);
  for (const rel of ["a.md", "b.md", "見出し/c.md"]) assert.equal(fs.readFileSync(path.join(current, rel), "utf8"), rel);
});

test("フォルダごと名前を変えたあとで止まっても、次に流すと前の名前の控えを新しい名前にする", async () => {
  const root = tempDir();
  const current = path.join(root, "タスク候補");
  fs.mkdirSync(current);
  fs.writeFileSync(path.join(current, ".kickoff-inbox.json"), '{"old":true}');
  await carryOverLegacyCandidates({ move: () => Promise.reject(new Error("呼ばない")) }, { id: 1 } as Project, root);
  assert.deepEqual(listTree(current), [".kickoff-candidate.json"]);
  assert.equal(fs.readFileSync(path.join(current, ".kickoff-candidate.json"), "utf8"), '{"old":true}');
});
