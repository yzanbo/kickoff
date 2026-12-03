// API のテスト: 全変更の数（作業場所ごとに、コミットしていない変更・プッシュしていないコミット・このブランチにしかないコミット。消す前の確かめと同じ数え方）
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import type { WorkplaceChanges } from "@shared/worktrees/types";
import { setup } from "@/app/core/testing/testServer";
import { bareRemote, commitFile, gitIn, gitRepo } from "@/foundation/core/testing/gitRepo";
import { tempDir } from "@/foundation/core/testing/tempDir";

type Ctx = ReturnType<typeof setup>;

const changesOf = async (ctx: Ctx, ids: number[]) => (await ctx.api("GET /api/worktree-changes", { query: { projects: ids.join(",") } })).body;

/** 数の行（作業場所の名前・ブランチ・数・使えないか） */
const row = (w: WorkplaceChanges) => [w.worktree === null ? "本体" : path.basename(w.worktree), w.branch, w.changes, w.unpushed, w.only_here, w.has_remote, w.missing];

test("全変更: 本体とワークツリーごとに数え（本体が先）、ワークツリーの数は消す前の確かめと同じ。フォルダを消したワークツリーは missing", async () => {
  const ctx = setup({ features: ["worktrees"] });
  const { project } = ctx;
  const { git } = gitRepo({ dir: project.repo_path, files: { "a.txt": "a\n" } });
  git("remote", "add", "origin", bareRemote(project.repo_path));
  git("fetch", "-q", "origin");
  // 本体: コミットしていない変更 2 つ（変えたファイルと新しいファイル）。main はリモートにある
  fs.writeFileSync(path.join(project.repo_path, "a.txt"), "changed\n");
  fs.writeFileSync(path.join(project.repo_path, "new.txt"), "n\n");
  const base = tempDir({ real: true });
  const add = (name: string) => {
    const dir = path.join(base, name);
    git("worktree", "add", "-q", "-b", `feat/${name}`, dir);
    return dir;
  };
  // a: プッシュしていないコミット 2 つと、コミットしていない変更 1 つ
  const a = add("a");
  commitFile(a, "x.txt", "x\n", "x1");
  commitFile(a, "y.txt", "y\n", "x2");
  fs.writeFileSync(path.join(a, "y.txt"), "y2\n");
  // b: プッシュ済みで何もない
  const b = add("b");
  commitFile(b, "b.txt", "b\n", "b");
  gitIn(b)("push", "-q", "origin", "feat/b");
  // gone: コミットを 1 つ足してから、フォルダを Kickoff の外で消した
  const gone = add("gone");
  commitFile(gone, "g.txt", "g\n", "g");
  fs.rmSync(gone, { recursive: true, force: true });

  const res = await changesOf(ctx, [project.id]);
  assert.equal(res.projects.length, 1);
  const [counted] = res.projects;
  assert.deepEqual([counted.project_id, counted.repo, counted.error], [project.id, true, null]);
  assert.deepEqual(counted.workplaces[0].worktree, null);
  assert.deepEqual(
    counted.workplaces.map(row).sort((x, y) => String(x[0]).localeCompare(String(y[0]))),
    [
      ["a", "feat/a", 1, 2, 2, true, false],
      ["b", "feat/b", 0, 0, 0, true, false],
      ["gone", "feat/gone", 0, 1, 1, true, true],
      ["本体", "main", 2, 0, 0, true, false],
    ],
  );
  // 消す前の確かめと同じ数
  const info = (await ctx.api("GET /api/projects/:projectId/git/worktrees/info", { params: { projectId: project.id }, query: { path: a } })).body;
  const counts = counted.workplaces.find((w) => w.worktree === a)!;
  assert.deepEqual([counts.changes, counts.unpushed, counts.only_here, counts.has_remote], [info.changes, info.unpushed, info.only_here, info.has_remote]);
});

test("全変更: リモートのないリポジトリはプッシュの数を 0 にし（has_remote: false）、このブランチにしかないコミットは数える", async () => {
  const ctx = setup({ features: ["worktrees"] });
  const { project } = ctx;
  const { git } = gitRepo({ dir: project.repo_path, files: { "a.txt": "a\n" } });
  const wt = path.join(tempDir({ real: true }), "w");
  git("worktree", "add", "-q", "-b", "feat/w", wt);
  commitFile(wt, "w.txt", "w\n", "w");
  const [counted] = (await changesOf(ctx, [project.id])).projects;
  assert.deepEqual(counted.workplaces.map(row), [
    ["本体", "main", 0, 0, 0, false, false],
    ["w", "feat/w", 0, 0, 1, false, false],
  ]);
});

test("全変更: 渡した順に返し、もうない・アーカイブした・共通のプロジェクトは外す。Git で管理していないプロジェクトは repo: false で空", async () => {
  const ctx = setup({ features: ["worktrees"] });
  const { project, store } = ctx;
  gitRepo({ dir: project.repo_path, files: { "a.txt": "a\n" } });
  const plain = store.projects.create({ name: "plain", repo_path: tempDir(), provider: "claude" });
  const archived = store.projects.create({ name: "archived", repo_path: tempDir(), provider: "claude" });
  store.projects.update(archived.id, { archived_at: "2026-01-01T00:00:00.000Z" });
  const common = store.projects.create({ name: "共通", repo_path: tempDir(), provider: "claude", kind: "common" });
  const res = await changesOf(ctx, [plain.id, archived.id, common.id, 9999, project.id]);
  assert.deepEqual(
    res.projects.map((p) => [p.project_id, p.repo, p.workplaces.length, p.error]),
    [
      [plain.id, false, 0, null],
      [project.id, true, 1, null],
    ],
  );
});

test("全変更: プロジェクトの指定が ID を , でつないだ形でなければ 400", async () => {
  const ctx = setup({ features: ["worktrees"] });
  for (const projects of ["", "1,a", "1,,2"]) {
    const res = await ctx.call("GET", `/api/worktree-changes?projects=${encodeURIComponent(projects)}`);
    assert.equal(res.status, 400, projects);
  }
});
