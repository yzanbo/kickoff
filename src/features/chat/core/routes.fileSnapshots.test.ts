// API のテスト: ファイルの控え（作業の始めと終わり・開いたときの前もっての控え。共通の準備は testing/testServer.ts）
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import { setup, until } from "@/app/core/testing/testServer";

test("ファイルの控え: どの AI の作業も始めと終わりに控え、開いたプロジェクト・チャットの作業場所は前もって控える（切っていれば取らない）", async () => {
  const { api, project, runner, provider, fileSnapshots, store, k } = setup({ features: ["chat"], chat: { fileSnapshots: true } });
  const root = path.join(k.paths.dataDir, "file-snapshots");
  fs.writeFileSync(path.join(project.repo_path, "a.txt"), "a0");
  await api("GET /api/projects/:projectId/chats", { params: { projectId: project.id } });
  await fileSnapshots!.idle();
  assert.equal(fs.readdirSync(root).length, 1);

  const release = provider.hold();
  const chatId: number = (await api("POST /api/projects/:projectId/chats", { params: { projectId: project.id }, body: { text: "1", provider: "codex" } })).body.id;
  // AI が動き出したら（始めの控えは頼んである）、控え終わるのを待つ
  await until(() => provider.prompts.length === 1);
  await fileSnapshots!.idle();
  // AI が作業の途中で変える
  fs.writeFileSync(path.join(project.repo_path, "a.txt"), "a1");
  release();
  await until(() => !runner.isBusy(chatId));
  await api("GET /api/chats/:chatId", { params: { chatId } });
  const user = store.events.list(chatId).find((e) => e.type === "user")!;
  const plan = await fileSnapshots!.preview(chatId, { id: user.id, message_uuid: user.type === "user" ? user.data.message_uuid : undefined }, project.repo_path);
  assert.deepEqual(plan.files.map((f) => [f.name, f.change]), [["a.txt", "modified"]]);

  const off = setup({ features: ["chat"] });
  assert.equal(off.fileSnapshots, null);
});
