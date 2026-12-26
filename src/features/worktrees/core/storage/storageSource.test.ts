// ワークツリーの使用容量: 同じリポジトリのプロジェクトをまとめる・見分け（Kickoff の外で作ったもの）・タスクでの分け方・出せない理由（実物の Git）
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import type { Project } from "@shared/projects/types";
import { setup, until } from "@/app/core/testing/testServer";
import { gitIn, gitRepo } from "@/foundation/core/testing/gitRepo";
import { tempDir } from "@/foundation/core/testing/tempDir";
import type { WorktreeTask } from "./storageSource";

type Setup = ReturnType<typeof open>;

function open() {
  const t = setup({ features: ["worktrees"] });
  const { dir: repo } = gitRepo({ dir: t.project.repo_path, files: { "a.txt": "a\n" } });
  const tasks: Record<string, WorktreeTask[]> = {};
  t.assembled.apis.worktrees.provideTasks(({ branch }) => tasks[branch ?? ""] ?? []);
  const add = (branch: string, folder = path.join(`${repo}-worktrees`, branch)) => {
    gitIn(repo)("worktree", "add", "-q", "-b", branch, folder);
    return fs.realpathSync(folder);
  };
  return { ...t, repo, tasks, add };
}
const detail = async ({ api }: Setup) => (await api("GET /api/storage/kinds/:kind", { params: { kind: "worktrees" } })).body;
const row = async (t: Setup, branch: string) => (await detail(t)).items.find((i) => i.label === branch)!;

test("タスクの状態で分け、終わっていないものが 1 つでもあれば「進行中」に入れる。進行中は［すべて選ぶ］を出さない", async () => {
  const t = open();
  const task = (number: number, state: WorktreeTask["state"]): WorktreeTask => ({ number, name: `仕事 ${number}`, state });
  Object.assign(t.tasks, { closed: [task(1, "done"), task(2, "cancelled")], mixed: [task(3, "done"), task(4, "implementing")] });
  for (const branch of ["closed", "mixed", "free"]) t.add(branch);
  const { groups, items } = await detail(t);
  assert.deepEqual(groups.map((g) => [g.id, g.select_all]), [["closed", true], ["none", true], ["open", false]]);
  assert.deepEqual(Object.fromEntries(items.map((i) => [i.label, i.group])), { closed: "closed", mixed: "open", free: "none" });
  assert.deepEqual(items.find((i) => i.label === "mixed")!.facts.slice(1), ["0003 仕事 3（完了）", "0004 仕事 4（実装中）"]);
});

test("Kickoff の外で作ったものは 1 個ずつだけ選べる。隣の -worktrees と、サブエージェントの場所は Kickoff で作ったもの", async () => {
  const t = open();
  t.add("here");
  t.add("agent", path.join(t.repo, ".claude/worktrees/agent"));
  t.add("outside", path.join(tempDir({ real: true }), "outside"));
  const { items } = await detail(t);
  assert.deepEqual(Object.fromEntries(items.map((i) => [i.label, i.select_alone])), { here: false, agent: false, outside: true });
  assert.ok((await row(t, "outside")).facts.includes("Kickoff の外で作ったもの"));
});

test("コミットしていない変更の数を出す。同じリポジトリのプロジェクトは 1 行に並べ、本体のフォルダにしているものは理由を出す", async () => {
  const t = open();
  const used = t.add("used");
  fs.writeFileSync(path.join(used, "new.txt"), "x");
  const other: Project = t.store.projects.create({ name: "別の名前", repo_path: used, provider: "claude" });
  const one = await row(t, "used");
  assert.deepEqual(one.facts, [`${t.project.name}、${other.name}`, "コミットしていない変更 1 件"]);
  assert.equal(one.blocked, "プロジェクト「別の名前」のフォルダにしています");
});

test("ゴミ箱のプロジェクトのものは、消せない理由を出す。フォルダのなくなった記録は出さない", async () => {
  const t = open();
  t.add("kept");
  fs.rmSync(t.add("gone"), { recursive: true });
  assert.deepEqual((await detail(t)).items.map((i) => [i.label, i.blocked]), [["kept", null]]);
  t.store.projects.setTrashed(t.project.id, new Date().toISOString());
  const one = await row(t, "kept");
  assert.match(one.facts[0], /（ゴミ箱のプロジェクト）$/);
  assert.match(one.blocked!, /先にプロジェクトを戻してください/);
});

test("測ると、1 つずつの大きさと合計が出る（消すと空く量を測れなければ、使用量で数える）", async () => {
  const t = open();
  const root = t.add("big");
  fs.writeFileSync(path.join(root, "big.bin"), Buffer.alloc(500_000, 1));
  await t.api("POST /api/storage/measure", { body: { kinds: ["worktrees"] } });
  const summary = async () => (await t.api("GET /api/storage")).body.kinds.find((k) => k.kind === "worktrees")!;
  await until(async () => !(await summary()).measuring, 10_000);
  const { bytes, freeable_unknown, failed } = await summary();
  assert.deepEqual([failed, freeable_unknown], [false, true]);
  assert.ok(bytes! >= 500_000);
  assert.equal((await row(t, "big")).size?.bytes, bytes);
});
