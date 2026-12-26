// API のテスト: 参考資料（同じ先・タスク自身を断る・ノート / ファイルが見つからない・ほかのプロジェクトのタスクとその名前）。足す・メモ・外す・記録は routes.test.ts
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import type { BusEvent } from "@shared/foundation/contract";
import type { TaskDetail, TaskRefKind } from "@shared/tasks/types";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { errorOf, setup } from "@/app/core/testing/testServer";

/** タスクの機能だけを組み立て、参考資料を足す・1 件を読む形を返す */
function setupRefs() {
  const t = setup({ features: ["tasks"] });
  const projectId = t.project.id;
  const notesDir = path.join(t.noteFake.defaultDir, t.project.name);
  const create = async (name: string, project = projectId) => (await t.api("POST /api/projects/:projectId/tasks", { params: { projectId: project }, body: { name } })).body.task.number as number;
  const add = (number: number, kind: TaskRefKind, target: string, project = projectId) => t.api("POST /api/projects/:projectId/tasks/:number/refs", { params: { projectId: project, number }, body: { kind, target } });
  const detail = async (number: number, project = projectId) => (await t.api("GET /api/projects/:projectId/tasks/:number", { params: { projectId: project, number } })).body as TaskDetail;
  return { ...t, projectId, notesDir, create, add, detail };
}

test("参考資料: 同じ先は 2 度足せず（409）、タスク自身は足せない（400）", async () => {
  const { create, add, detail } = setupRefs();
  const n = await create("資料");
  const other = await create("相手");
  assert.equal((await add(n, "task", String(other))).status, 201);
  const again = await add(n, "task", "0002");
  assert.equal(again.status, 409);
  assert.match(errorOf(again), /もう参考資料にあります（ID \d+）/);
  assert.equal((await add(n, "url", "https://example.com/a")).status, 201);
  // URL は形をそろえてから比べる
  assert.equal((await add(n, "url", " https://example.com/a ")).status, 409);
  const self = await add(n, "task", String(n));
  assert.equal(self.status, 400);
  assert.match(errorOf(self), /タスク自身は参考資料にできません/);
  assert.equal((await detail(n)).refs.length, 2);
});

test("参考資料: ノート・ファイルの先がないと 1 件の画面で missing になり（控えには書かない）、ノートをゴミ箱へ入れると知らせ tasks で取り直させる", async () => {
  const { api, bus, project, projectId, notesDir, create, add, detail } = setupRefs();
  const n = await create("資料");
  fs.mkdirSync(path.join(notesDir, "設計"), { recursive: true });
  fs.writeFileSync(path.join(notesDir, "設計", "画面.md"), "");
  fs.mkdirSync(path.join(project.repo_path, "src"), { recursive: true });
  fs.writeFileSync(path.join(project.repo_path, "src", "a.ts"), "");
  for (const [kind, target] of [
    ["note", "設計/画面.md"],
    ["note", "設計"],
    ["note", "ない.md"],
    ["file", "src/a.ts"],
    ["file", "src/ない.ts"],
    ["url", "https://example.com/"],
  ] as const)
    assert.equal((await add(n, kind, target)).status, 201);
  assert.deepEqual(
    (await detail(n)).refs.map((r) => [r.target, r.missing]),
    [
      ["設計/画面.md", false],
      ["設計", false],
      ["ない.md", true],
      ["src/a.ts", false],
      ["src/ない.ts", true],
      ["https://example.com/", false],
    ],
  );
  const backup = JSON.parse(fs.readFileSync(path.join(notesDir, "_tasks", "0001_資料", ".kickoff-task.json"), "utf8"));
  assert.deepEqual(Object.keys(backup.refs[0]).sort(), ["kind", "memo", "target"]);

  const events: BusEvent[] = [];
  bus.subscribe((e) => events.push(e));
  assert.equal((await api("DELETE /api/projects/:projectId/note", { params: { projectId }, query: { path: "設計/画面.md" } })).status, 200);
  assert.deepEqual(
    events.filter((e) => e.type === "tasks"),
    [{ type: "tasks", project_id: projectId, number: n }],
  );
  assert.equal((await detail(n)).refs[0].missing, true);
});

test("参考資料: ほかのプロジェクト（共通を含む）のタスクを「プロジェクト ID:番号」で足せる。ないプロジェクト・タスクは断り、記録にはそのときのプロジェクトの名前が残る", async () => {
  const { store, projectId, create, add, detail } = setupRefs();
  const other = store.projects.create({ name: "q", repo_path: tempDir(), provider: "claude" });
  const common = store.projects.create({ name: "共通", repo_path: tempDir(), provider: "claude", kind: "common" });
  const n = await create("資料");
  const theirs = await create("向こうの作業", other.id);
  const shared = await create("共通の作業", common.id);
  assert.equal((await add(n, "task", `${other.id}:${theirs}`)).status, 201);
  assert.equal((await add(n, "task", `${common.id}:${shared}`)).status, 201);
  // 同じプロジェクトを ID で指しても番号だけにそろえる
  const sameOwn = await create("こちらの作業");
  assert.equal((await add(n, "task", `${projectId}:${sameOwn}`)).status, 201);
  assert.match(errorOf(await add(n, "task", `${other.id}:99`)), /タスク q 0099 が見つかりません/);
  assert.match(errorOf(await add(n, "task", "999:1")), /プロジェクト ID 999 が見つかりません/);
  assert.equal((await add(n, "task", "q:1")).status, 400);
  // ほかのプロジェクトのタスクからも、こちらのタスクを指せる（向こうから見るとこちらがほかのプロジェクト）
  assert.equal((await add(theirs, "task", `${projectId}:${n}`, other.id)).status, 201);

  const d = await detail(n);
  assert.deepEqual(
    d.refs.map((r) => r.target),
    [`${other.id}:${theirs}`, `${common.id}:${shared}`, String(sameOwn)],
  );
  assert.deepEqual(
    d.events.filter((e) => e.detail.kind === "ref_added").map((e) => e.detail),
    [
      { kind: "ref_added", ref_kind: "task", target: `${other.id}:${theirs}`, title: "向こうの作業", project: "q" },
      { kind: "ref_added", ref_kind: "task", target: `${common.id}:${shared}`, title: "共通の作業", project: "共通" },
      { kind: "ref_added", ref_kind: "task", target: String(sameOwn), title: "こちらの作業", project: null },
    ],
  );
  assert.deepEqual(
    (await detail(theirs, other.id)).refs.map((r) => r.target),
    [`${projectId}:${n}`],
  );
});

test("参考資料: ほかのプロジェクトのタスクは 1 件の画面に番号で引いた名前を添え（画面がその一覧を読まないため）、名前を変えると変わり、消したタスク・プロジェクトは見つからない", async () => {
  const { api, store, create, add, detail } = setupRefs();
  const other = store.projects.create({ name: "q", repo_path: tempDir(), provider: "claude" });
  const third = store.projects.create({ name: "r", repo_path: tempDir(), provider: "claude" });
  const n = await create("資料");
  const theirs = await create("向こうの作業", other.id);
  const gone = await create("消す作業", other.id);
  const far = await create("遠くの作業", third.id);
  const own = await create("こちらの作業");
  for (const target of [`${other.id}:${theirs}`, `${other.id}:${gone}`, `${third.id}:${far}`, String(own)]) assert.equal((await add(n, "task", target)).status, 201);
  const view = async () => (await detail(n)).refs.map((r) => [r.target, r.missing, r.task_name]);
  // 同じプロジェクトのタスクの名前は添えない（画面がこのプロジェクトの一覧から引く）
  assert.deepEqual(await view(), [
    [`${other.id}:${theirs}`, false, "向こうの作業"],
    [`${other.id}:${gone}`, false, "消す作業"],
    [`${third.id}:${far}`, false, "遠くの作業"],
    [String(own), false, null],
  ]);

  assert.equal((await api("PATCH /api/projects/:projectId/tasks/:number", { params: { projectId: other.id, number: theirs }, body: { name: "直した作業" } })).status, 200);
  assert.equal((await api("DELETE /api/projects/:projectId/tasks/:number", { params: { projectId: other.id, number: gone } })).status, 204);
  // プロジェクトを消すと、そのタスクも表ごと消える
  store.projects.delete(third.id);
  assert.deepEqual(await view(), [
    [`${other.id}:${theirs}`, false, "直した作業"],
    [`${other.id}:${gone}`, true, null],
    [`${third.id}:${far}`, true, null],
    [String(own), false, null],
  ]);
});
