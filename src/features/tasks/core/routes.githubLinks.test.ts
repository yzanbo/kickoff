// API のテスト: タスクの GitHub PR・Issue 紐づけ（複数追加・URL 正規化と重複防止・別リポジトリ同番号・解除・控えからの復元・GitHub に聞いた状態）
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import type { TaskDetail } from "@shared/tasks/types";
import { Invalid } from "@/foundation/core/errors";
import { errorOf, setup } from "@/app/core/testing/testServer";
import { TASK_GITHUB_MISSING } from "./githubStates";

/** withGitHub なら GitHub の機能も作る（GitHub の答えは ghFake。連携先は o/r） */
function setupGitHubLinks(withGitHub = false) {
  const t = setup({ features: withGitHub ? ["github", "tasks"] : ["tasks"] });
  const projectId = t.project.id;
  const root = path.join(t.noteFake.defaultDir, t.project.name, "_tasks");
  const create = async (name: string) => (await t.api("POST /api/projects/:projectId/tasks", { params: { projectId }, body: { name } })).body.task.number as number;
  const detail = async (number: number) => (await t.api("GET /api/projects/:projectId/tasks/:number", { params: { projectId, number } })).body as TaskDetail;
  const addLink = (number: number, url: string) =>
    t.api("POST /api/projects/:projectId/tasks/:number/github-links", { params: { projectId, number }, body: { url } });
  const removeLink = (number: number, linkId: number) =>
    t.api("DELETE /api/projects/:projectId/tasks/:number/github-links/:linkId", { params: { projectId, number, linkId } });
  const states = async (number: number) => (await t.api("GET /api/projects/:projectId/tasks/:number/github-states", { params: { projectId, number } })).body;
  return { ...t, projectId, root, create, detail, addLink, removeLink, states };
}

test("GitHub 紐づけ: 複数の PR・Issue を登録でき、URL 表記ゆれの重複を防ぎ、別リポジトリ同番号は別件として保存・1 件解除できる", async () => {
  const { create, detail, addLink, removeLink } = setupGitHubLinks();
  const n = await create("GitHub連携");

  // 1 件目 PR 追加（/files 付きでも正規化される）
  const r1 = await addLink(n, "https://github.com/Nexy-Apps/Kickoff/pull/42/files?w=1");
  assert.equal(r1.status, 201);
  assert.deepEqual(
    r1.body.github_links.map((l) => [l.kind, l.repo, l.number, l.url]),
    [["pr", "Nexy-Apps/Kickoff", 42, "https://github.com/Nexy-Apps/Kickoff/pull/42"]],
  );

  // 表記違いの同じ PR は 409 重複エラー
  const dup = await addLink(n, "https://GITHUB.COM/nexy-apps/kickoff/pull/42#discussion_r1");
  assert.equal(dup.status, 409);
  assert.match(errorOf(dup), /既にこのタスクに紐づけられています/);

  // 別リポジトリの同じ番号・同じリポジトリの Issue は別件として登録できる
  assert.equal((await addLink(n, "https://github.com/other/repo/pull/42")).status, 201);
  assert.equal((await addLink(n, "https://github.com/Nexy-Apps/Kickoff/issues/42")).status, 201);

  // PR・Issue 以外の URL は 400 で理由を返す
  const bad = await addLink(n, "https://github.com/Nexy-Apps/Kickoff/commits/main");
  assert.equal(bad.status, 400);
  assert.match(errorOf(bad), /PR または Issue の URL/);

  const beforeRemove = await detail(n);
  assert.equal(beforeRemove.github_links.length, 3);

  // 1 件外してもほかの紐づけは残る
  const removed = await removeLink(n, beforeRemove.github_links[1]!.id);
  assert.equal(removed.status, 200);
  assert.deepEqual(
    removed.body.github_links.map((l) => [l.kind, l.repo, l.number]),
    [
      ["pr", "Nexy-Apps/Kickoff", 42],
      ["issue", "Nexy-Apps/Kickoff", 42],
    ],
  );
  assert.deepEqual(
    removed.body.events.filter((e) => e.detail.kind === "github_link_added" || e.detail.kind === "github_link_removed").map((e) => e.detail.kind),
    ["github_link_added", "github_link_added", "github_link_added", "github_link_removed"],
  );
});

test("GitHub 紐づけ: タスクの控えに保存され、取り込みで復元される", async () => {
  const { api, projectId, root, create, detail, addLink } = setupGitHubLinks();
  const n = await create("控え復元");
  await addLink(n, "https://github.com/org/app/pull/10");
  await addLink(n, "https://github.com/org/app/issues/20");

  const backup = JSON.parse(fs.readFileSync(path.join(root, "0001_控え復元", ".kickoff-task.json"), "utf8"));
  assert.equal(backup.github_links.length, 2);

  // 別番号フォルダへ写して取り込み → GitHub 紐づけが復元される
  const copyDir = path.join(root, "0050_取り込み先");
  fs.mkdirSync(copyDir, { recursive: true });
  fs.writeFileSync(path.join(copyDir, ".kickoff-task.json"), JSON.stringify({ ...backup, number: 50, name: "取り込み先" }));
  const imported = await api("POST /api/projects/:projectId/task-imports", { params: { projectId }, body: { folders: ["0050_取り込み先"] } });
  assert.deepEqual(imported.body, { imported: [50], failed: [], kept_backups: [], dropped_waits: [] });

  const restored = await detail(50);
  assert.deepEqual(
    restored.github_links.map((l) => [l.host, l.repo, l.kind, l.number, l.url]),
    [
      ["github.com", "org/app", "pr", 10, "https://github.com/org/app/pull/10"],
      ["github.com", "org/app", "issue", 20, "https://github.com/org/app/issues/20"],
    ],
  );

  // 大文字混じりの host を含む控えは小文字へ正規化・重複排除して復元される
  const upperBackup = {
    ...backup,
    number: 51,
    name: "大文字ホスト",
    github_links: [
      { host: "GITHUB.COM", repo: "Org/App", kind: "pr", number: 10, url: "https://github.com/Org/App/pull/10", created_at: "2026-12-01T00:00:00.000Z" },
      { host: "github.com", repo: "org/app", kind: "pr", number: 10, url: "https://github.com/org/app/pull/10", created_at: "2026-12-01T00:01:00.000Z" },
    ],
  };
  const copyUpperDir = path.join(root, "0051_大文字ホスト");
  fs.mkdirSync(copyUpperDir, { recursive: true });
  fs.writeFileSync(path.join(copyUpperDir, ".kickoff-task.json"), JSON.stringify(upperBackup));
  assert.deepEqual(await api("POST /api/projects/:projectId/task-imports", { params: { projectId }, body: { folders: ["0051_大文字ホスト"] } }).then((r) => r.body), { imported: [51], failed: [], kept_backups: [], dropped_waits: [] });
  assert.deepEqual(
    (await detail(51)).github_links.map((l) => [l.host, l.repo, l.kind, l.number]),
    [["github.com", "Org/App", "pr", 10]],
  );
});

test("GitHub 紐づけの状態: GitHub に聞いた要約（ないものは理由つき）と連携先を返す。聞けなければ最後に確認したものと理由", async () => {
  const { create, addLink, states, ghFake } = setupGitHubLinks(true);
  const n = await create("状態");
  await addLink(n, "https://github.com/o/r/pull/42");
  await addLink(n, "https://github.com/o/r/issues/7");
  await addLink(n, "https://github.com/x/y/pull/1");
  const merged = { __typename: "PullRequest", number: 42, title: "直す", state: "MERGED", url: "https://github.com/o/r/pull/42", isDraft: false, headRefName: "fix/a", baseRefName: "main", headRepositoryOwner: { login: "o" } };
  ghFake.graphql = () => ({ r0: { n42: merged, n7: null }, r1: null });

  const got = await states(n);
  assert.deepEqual(got.linked, { host: "github.com", repo: "o/r" });
  assert.deepEqual(
    got.states.map((s) => [s.item?.state ?? null, s.item?.head_ref ?? null, s.item?.base_ref ?? null, s.problem]),
    [
      ["merged", "fix/a", "main", null],
      [null, null, null, TASK_GITHUB_MISSING],
      [null, null, null, TASK_GITHUB_MISSING],
    ],
  );
  // 同じホストは 1 回にまとめて聞く
  assert.deepEqual(
    ghFake.calls.map((c) => [c.kind, c.vars]),
    [["graphql", { owner0: "o", name0: "r", owner1: "x", name1: "y" }]],
  );

  const offline = "GitHub につながりませんでした。ネットワークを確かめてください";
  ghFake.graphql = () => {
    throw new Invalid(offline);
  };
  assert.deepEqual(
    (await states(n)).states.map((s) => [s.item?.state ?? null, s.problem]),
    [
      ["merged", offline],
      [null, offline],
      [null, offline],
    ],
  );
});

test("GitHub 紐づけの状態: GitHub の機能を作っていなければ聞かずに理由（連携先なし）。紐づけがなければ空", async () => {
  const { create, addLink, states } = setupGitHubLinks();
  const n = await create("GitHub なし");
  assert.deepEqual(await states(n), { states: [], linked: null });
  await addLink(n, "https://github.com/o/r/pull/42");
  assert.deepEqual(
    (await states(n)).states.map((s) => [s.item, s.problem]),
    [[null, "GitHub に聞けません"]],
  );
});
