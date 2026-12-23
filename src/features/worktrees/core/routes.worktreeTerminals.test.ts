// ワークツリーを消すときの内蔵ターミナル: 消す前の確かめに開いているターミナルが載り、「閉じる」（close_terminals。省けば閉じる）でそのフォルダのシェルだけを止める
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { onTestFinished, test } from "vitest";
import { setup } from "@/app/core/testing/testServer";
import { gitRepo } from "@/foundation/core/testing/gitRepo";

type Ctx = ReturnType<typeof setup>;

/** Git のプロジェクトに、ワークツリー（branch）と、ワークツリーの中・中のフォルダ・本体で開いたターミナルを用意する */
async function withTerminals(ctx: Ctx, branch: string) {
  const { dir: repo } = gitRepo({ dir: ctx.project.repo_path, files: { "a.txt": "a\n", "sub/b.txt": "b\n" } });
  const list = (await ctx.api("POST /api/projects/:projectId/git/worktrees", { params: { projectId: ctx.project.id }, body: { branch } })).body;
  const wt = list.find((w) => w.branch === branch)!;
  const open = (key: string, cwd: string, command: string | null, meta: { project_id: number; title: string } | null) =>
    ctx.call("POST", "/api/terminals", { key, cwd, cols: 80, rows: 24, owner: "wc:1", start: command ? { command, env: null } : null, meta });
  await open("dev", wt.path, "npm run dev", { project_id: ctx.project.id, title: "dev" });
  // プロジェクトのないシェルも、ワークツリーの中で開いていれば数える（フォルダごとゴミ箱へ移るので）
  await open("sub", path.join(wt.root, "sub"), null, null);
  await open("main", repo, null, { project_id: ctx.project.id, title: "本体" });
  const shellIn = (cwd: string) => ctx.terminalFake.spawned.find((s) => s.cwd === cwd)!;
  return { repo, wt, dev: shellIn(wt.path), sub: shellIn(path.join(wt.root, "sub")), main: shellIn(repo) };
}

const remove = (ctx: Ctx, folder: string, body: { delete_branch?: boolean; close_terminals?: boolean } = {}) =>
  ctx.api("POST /api/projects/:projectId/git/worktrees/remove", { params: { projectId: ctx.project.id }, body: { path: folder, ...body } });
const keysOf = async (ctx: Ctx) => (await ctx.api("GET /api/terminals")).body.map((t) => t.key).sort();

test("消す前の確かめに、そのワークツリー（とその中）で開いているターミナルの名前とコマンドが載り、閉じるを選ぶと（省いても）そのシェルだけが止まる", async () => {
  const ctx = setup({ features: ["worktrees", "terminal"] });
  const { wt, dev, sub, main } = await withTerminals(ctx, "feat/term");
  const info = (await ctx.api("GET /api/projects/:projectId/git/worktrees/info", { params: { projectId: ctx.project.id }, query: { path: wt.path } })).body;
  assert.deepEqual(info.terminals, [{ title: "dev", command: "npm run dev" }, { title: "ターミナル", command: null }]);
  const stopped: string[][] = [];
  onTestFinished(ctx.bus.subscribe((e) => void (e.type === "terminals_stopped" && stopped.push([...e.keys].sort()))));
  const res = await remove(ctx, wt.path);
  assert.equal(res.status, 200);
  assert.deepEqual([dev.killed, sub.killed, main.killed], [true, true, false]);
  assert.deepEqual(await keysOf(ctx), ["main"]);
  // 止めたシェルのキーを知らせる（画面はそのタブを閉じる）
  assert.deepEqual(stopped, [["dev", "sub"]]);
});

test("閉じるを外すとターミナルは残る。消せなかったときも（閉じるを選んでいても）止めない", async () => {
  const ctx = setup({ features: ["worktrees", "terminal"] });
  const kept = await withTerminals(ctx, "feat/keep");
  assert.equal((await remove(ctx, kept.wt.path, { close_terminals: false })).status, 200);
  assert.deepEqual([kept.dev.killed, kept.sub.killed], [false, false]);
  assert.deepEqual(await keysOf(ctx), ["dev", "main", "sub"]);

  const failing = setup({ features: ["worktrees", "terminal"] });
  const { repo, wt, dev } = await withTerminals(failing, "feat/lock");
  // ブランチの参照の鍵を先に取っておくと、git branch -D が断る（フォルダは元へ戻る）
  fs.writeFileSync(path.join(repo, ".git", "refs", "heads", "feat", "lock.lock"), "");
  assert.ok((await remove(failing, wt.path, { delete_branch: true })).status >= 400);
  assert.equal(dev.killed, false);
});

test("同じ場所が別のフォルダに替わっていたら、閉じるを選んでいても、そこで開いているターミナルは止めない", async () => {
  const ctx = setup({ features: ["worktrees", "terminal"] });
  const { wt, dev, sub } = await withTerminals(ctx, "feat/replaced");
  fs.rmSync(wt.root, { recursive: true });
  gitRepo({ dir: wt.root, files: { "mine.txt": "別の作業\n" } });
  assert.equal((await remove(ctx, wt.path, { close_terminals: true })).status, 200);
  assert.deepEqual([dev.killed, sub.killed], [false, false]);
});
