// API のテスト: プロジェクトのブランチ名接頭辞固定設定（task-branch-settings + SSE）と拡張された branch-name 提案ルート
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import type { BusEvent } from "@shared/foundation/contract";
import { DEFAULT_TASK_BRANCH_SETTINGS } from "@shared/tasks/branches";
import { gitRepo } from "@/foundation/core/testing/gitRepo";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { errorOf, setup } from "@/app/core/testing/testServer";

test("ブランチ接頭辞設定 API: 既定値を返し、保存時に SSE task_branch_settings を発行。不正値 400・共通プロジェクト PUT は 409", async () => {
  const { api, call, bus, store, project } = setup({ features: ["tasks"] });
  const projectId = project.id;
  const events: BusEvent[] = [];
  const off = bus.subscribe((e) => events.push(e));
  try {
    const def = await api("GET /api/projects/:projectId/task-branch-settings", { params: { projectId } });
    assert.equal(def.status, 200);
    assert.deepEqual(def.body, DEFAULT_TASK_BRANCH_SETTINGS);

    const saved = await api("PUT /api/projects/:projectId/task-branch-settings", {
      params: { projectId },
      body: { default_prefix: null, ai_can_edit_prefix: false },
    });
    assert.equal(saved.status, 200);
    assert.deepEqual(saved.body, { default_prefix: null, ai_can_edit_prefix: false });
    assert.deepEqual(events.filter((e) => e.type === "task_branch_settings").at(-1), {
      type: "task_branch_settings",
      project_id: projectId,
      settings: { default_prefix: null, ai_can_edit_prefix: false },
    });

    const bad = await call("PUT", `/api/projects/${projectId}/task-branch-settings`, { default_prefix: "unknown/", ai_can_edit_prefix: true });
    assert.equal(bad.status, 400);

    const common = store.projects.create({ name: "共通", repo_path: tempDir(), provider: "claude", kind: "common" });
    const refused = await api("PUT /api/projects/:projectId/task-branch-settings", {
      params: { projectId: common.id },
      body: { default_prefix: "feature/", ai_can_edit_prefix: true },
    });
    assert.equal(refused.status, 409);
  } finally {
    off();
  }
});

test("ブランチ名提案拡張: 詳細設定（model/effort/instruction）・AI編集可否・8 候補/候補外/なし・既存 WT 重複回避・非公開ノート除外", async () => {
  const { api, provider, store, notes, project } = setup({ features: ["tasks", "worktrees"] });
  const projectId = project.id;
  gitRepo({ dir: project.repo_path, files: { "a.txt": "a\n" } });
  const created = await api("POST /api/projects/:projectId/tasks", { params: { projectId }, body: { name: "レビュー機能" } });
  const n = created.body.task.number;

  // 1. ［∨］設定で model・effort・instruction を指定 + ai_can_edit_prefix: false で左端固定を優先
  provider.askReply = "feature/ignore-this-prefix";
  const lockedRes = await api("POST /api/projects/:projectId/tasks/:number/branch-name", {
    params: { projectId, number: n },
    body: {
      provider: "claude",
      model: "opus",
      effort: "high",
      prefix: "fix/",
      ai_can_edit_prefix: false,
      instruction: "feature/ にして",
    },
  });
  assert.equal(lockedRes.status, 200);
  assert.deepEqual(lockedRes.body, {
    branch: "fix/0001-ignore-this-prefix",
    prefix: "fix/",
    suffix: "0001-ignore-this-prefix",
  });
  const asked1 = provider.asked.at(-1)!;
  assert.equal(asked1.modelId, "opus");
  assert.equal(asked1.effort, "high");
  assert.match(asked1.prompt, /feature\/ にして/);
  assert.match(asked1.prompt, /後ろの名前の参考にだけ使って/);

  // 2. 「なし」+ AI編集不可は接頭辞なし + <4桁番号>-<英語名>
  provider.askReply = "docs/review-targets";
  const noneLocked = await api("POST /api/projects/:projectId/tasks/:number/branch-name", {
    params: { projectId, number: n },
    body: { provider: "codex", prefix: null, ai_can_edit_prefix: false },
  });
  assert.deepEqual(noneLocked.body, { branch: "0001-review-targets", prefix: null, suffix: "0001-review-targets" });

  // 3. 保存したプロジェクト既定値を使い、AI編集可で 8 候補・候補外・接頭辞なし・既存ワークツリー重複回避を確認
  await api("PUT /api/projects/:projectId/task-branch-settings", {
    params: { projectId },
    body: { default_prefix: "task/", ai_can_edit_prefix: true },
  });
  provider.askReply = "feature/add-review-flow";
  const feat = await api("POST /api/projects/:projectId/tasks/:number/branch-name", {
    params: { projectId, number: n },
    body: { provider: "claude" },
  });
  assert.deepEqual(feat.body, { branch: "feature/0001-add-review-flow", prefix: "feature/", suffix: "0001-add-review-flow" });

  // 既存ワークツリーと同名なら -2 が付き suffix も追従する
  await api("POST /api/projects/:projectId/git/worktrees", { params: { projectId }, body: { branch: "feature/0001-add-review-flow" } });
  const deduped = await api("POST /api/projects/:projectId/tasks/:number/branch-name", {
    params: { projectId, number: n },
    body: { provider: "claude" },
  });
  assert.deepEqual(deduped.body, { branch: "feature/0001-add-review-flow-2", prefix: "feature/", suffix: "0001-add-review-flow-2" });

  provider.askReply = "release/review-flow";
  const customPrefix = await api("POST /api/projects/:projectId/tasks/:number/branch-name", {
    params: { projectId, number: n },
    body: { provider: "claude" },
  });
  assert.deepEqual(customPrefix.body, { branch: "release/0001-review-flow", prefix: null, suffix: "release/0001-review-flow" });

  provider.askReply = "simple-name";
  const noPrefix = await api("POST /api/projects/:projectId/tasks/:number/branch-name", {
    params: { projectId, number: n },
    body: { provider: "claude" },
  });
  assert.deepEqual(noPrefix.body, { branch: "0001-simple-name", prefix: null, suffix: "0001-simple-name" });

  // 4. AI に見せないノート配下のプロジェクト（views.visible === false）では .md 本文をプロンプトに渡さない
  const hiddenNotesDir = path.join(notes.hiddenDirs()[0]!, "secret-proj");
  const hiddenProj = store.projects.create({ name: "非公開", repo_path: tempDir(), provider: "claude" });
  store.projects.update(hiddenProj.id, { note_dir: hiddenNotesDir });
  const hiddenTask = (await api("POST /api/projects/:projectId/tasks", { params: { projectId: hiddenProj.id }, body: { name: "秘密" } })).body.task;
  fs.writeFileSync(path.join(hiddenNotesDir, "_tasks", hiddenTask.folder, "_spec", "秘密.md"), "SECRET_TOKEN_12345\n");
  provider.askReply = "secret-work";
  const hiddenRes = await api("POST /api/projects/:projectId/tasks/:number/branch-name", {
    params: { projectId: hiddenProj.id, number: hiddenTask.number },
    body: { provider: "claude" },
  });
  assert.equal(hiddenRes.status, 200);
  assert.ok(!(provider.asked.at(-1)?.prompt ?? "").includes("SECRET_TOKEN_12345"));

  // 不正な結果文字列は 400
  provider.askReply = "日本語";
  assert.equal(errorOf(await api("POST /api/projects/:projectId/tasks/:number/branch-name", { params: { projectId, number: n }, body: { provider: "claude" } })).length > 0, true);
});
