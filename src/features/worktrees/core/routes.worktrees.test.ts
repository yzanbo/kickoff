// ワークツリーの一覧: HEAD の見張り（ブランチを替えた・コミットした・プッシュしたら worktrees_changed で知らせる）と作業場所の色（覚えて変えない）
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import { PROJECT_HUES, workplaceDefaultHue } from "@shared/foundation/hues";
import type { GitWorktree } from "@shared/foundation/workplace";
import type { BusEvent } from "@shared/foundation/contract";
import { errorOf, setup, until } from "@/app/core/testing/testServer";
import { bareRemote, gitIn, gitRepo } from "@/foundation/core/testing/gitRepo";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { canWatchDirectory } from "@/foundation/core/testing/canWatchDirectory";

type Ctx = ReturnType<typeof setup>;

const list = async (ctx: Ctx) => (await ctx.api("GET /api/projects/:projectId/git/worktrees", { params: { projectId: ctx.project.id } })).body;
const hueOf = (worktrees: GitWorktree[], where: string) => worktrees.find((w) => w.path === where)?.hue;

/** そのプロジェクトの worktrees_changed の数と、増えるまで待つ・見張りが知らせを受けられるまで待つ関数 */
function watchEvents(ctx: Ctx) {
  const events: BusEvent[] = [];
  ctx.bus.subscribe((e) => events.push(e));
  const changed = () => events.filter((e) => e.type === "worktrees_changed" && e.project_id === ctx.project.id).length;
  // OS のフォルダの見張りの知らせは、負荷が高いと 2 秒を超えて遅れる（2.8 秒かかって落ちた）ので長く待つ
  const changedSince = (before: number) => until(() => changed() > before, 10_000);
  /**
   * touch（既定は dir の HEAD を同じ値で書き直す）の変化を見張りが知らせるようになるまで待つ（macOS の FSEvents は見張りを始めた直後の変化を取りこぼすことがある）。
   * 知らせが来るまで 1 秒ごとに書き直す（続けて書くと、まとめる間が延びて知らせが出ない）
   */
  const watching = async (dir: string, touch = () => void gitIn(dir)("symbolic-ref", "HEAD", gitIn(dir)("symbolic-ref", "HEAD").trim())) => {
    const before = changed();
    for (let i = 0; i < 10 && changed() === before; i++) {
      touch();
      await until(() => changed() > before, 1000).catch(() => {});
    }
    assert.ok(changed() > before, `${dir} の見張りが知らせません`);
  };
  return { changed, changedSince, watching };
}

test("作業場所の色: 本体はプロジェクトの色、ワークツリーは互いに被らない色を覚え、ブランチを替えても・ほかを足しても・作り直しても変わらない", async () => {
  const ctx = setup({ features: ["worktrees"] });
  const { dir: repo } = gitRepo({ dir: ctx.project.repo_path, files: { "a.txt": "a\n" } });
  const git = gitIn(repo);
  const base = tempDir();
  const a = path.join(base, "a");
  git("worktree", "add", "-q", "-b", "feat/a", a);
  git("worktree", "add", "-q", "-b", "feat/b", path.join(base, "b"));
  const first = await list(ctx);
  const main = first.find((w) => w.main)!;
  assert.equal(main.hue, workplaceDefaultHue(ctx.project.id, ""));
  const hues = first.map((w) => w.hue);
  assert.ok(hues.every((h) => h !== undefined && (PROJECT_HUES as readonly number[]).includes(h)));
  assert.equal(new Set(hues).size, hues.length);
  const aHue = hueOf(first, a);
  // ブランチを替える・ほかのワークツリーを足す
  gitIn(a)("switch", "-q", "-c", "zzz");
  git("worktree", "add", "-q", "-b", "aaa", path.join(base, "0"));
  assert.equal(hueOf(await list(ctx), a), aHue);
  // 同じフォルダに作り直しても同じ色
  git("worktree", "remove", a);
  git("worktree", "add", "-q", "-b", "feat/again", a);
  assert.equal(hueOf(await list(ctx), a), aHue);
});

test("HEAD の見張り: 本体・ワークツリーのブランチ切り替えと、最初のワークツリーの追加・削除を知らせる", async (t) => {
  if (!(await canWatchDirectory())) t.skip("この環境では OS のディレクトリ監視を開始できません（EMFILE）。実際の監視は別の環境で確認してください");
  const ctx = setup({ features: ["worktrees"] });
  const { dir: repo } = gitRepo({ dir: ctx.project.repo_path, files: { "a.txt": "a\n" } });
  const git = gitIn(repo);
  // git はワークツリーを実際のパス（/tmp → /private/tmp）で返すので、比べるパスも実際のパスにする
  const wt = path.join(tempDir({ real: true }), "w");
  const { changed, changedSince, watching } = watchEvents(ctx);
  await list(ctx);
  await watching(repo);
  git("switch", "-q", "-c", "other");
  await changedSince(0);
  let before = changed();
  git("worktree", "add", "-q", "-b", "feat/w", wt);
  await changedSince(before);
  assert.equal((await list(ctx)).find((w) => w.path === wt)?.branch, "feat/w");
  await watching(wt);
  before = changed();
  gitIn(wt)("switch", "-q", "-c", "feat/w2");
  await changedSince(before);
  assert.equal((await list(ctx)).find((w) => w.path === wt)?.branch, "feat/w2");
  before = changed();
  git("worktree", "remove", wt);
  await changedSince(before);
  assert.equal((await list(ctx)).some((w) => w.path === wt), false);
});

test("参照の見張り: ターミナルでのコミット（HEAD は書き換わらず、ブランチの参照だけが変わる）とプッシュも知らせる", async (t) => {
  if (!(await canWatchDirectory({ recursive: true }))) t.skip("この環境では OS のディレクトリ監視を開始できません（EMFILE）。実際の監視は別の環境で確認してください");
  const ctx = setup({ features: ["worktrees"] });
  const { dir: repo } = gitRepo({ dir: ctx.project.repo_path, files: { "a.txt": "a\n" } });
  const git = gitIn(repo);
  git("remote", "add", "origin", bareRemote());
  git("push", "-q", "origin", "main");
  const wt = path.join(tempDir({ real: true }), "w");
  git("worktree", "add", "-q", "-b", "feat/w", wt);
  const inWt = gitIn(wt);
  const { changed, changedSince, watching } = watchEvents(ctx);
  await list(ctx);
  // 参照のフォルダの見張りが動き出すまで、知らせが来るまで参照を足す
  let warm = 0;
  await watching(path.join(repo, ".git", "refs"), () => void git("update-ref", `refs/heads/warm-${++warm}`, "HEAD"));
  let before = changed();
  fs.writeFileSync(path.join(wt, "b.txt"), "b\n");
  inWt("add", "b.txt");
  inWt("commit", "-q", "-m", "b");
  await changedSince(before);
  before = changed();
  inWt("push", "-q", "origin", "feat/w");
  await changedSince(before);
});

test("共通の一覧は、作業フォルダが Git のリポジトリの中にあっても空（Git の作業場所を持たない）", async () => {
  const ctx = setup({ features: ["worktrees"] });
  const { dir: repo } = gitRepo({ dir: ctx.project.repo_path, files: { "a.txt": "a\n" } });
  const work = path.join(repo, ".common-work");
  fs.mkdirSync(work);
  const common = ctx.store.projects.create({ name: "共通", repo_path: work, provider: "claude", kind: "common" });
  const res = await ctx.api("GET /api/projects/:projectId/git/worktrees", { params: { projectId: common.id } });
  assert.deepEqual(res.body, []);
  assert.equal((await list(ctx)).length, 1);
});

test("一覧: プロジェクトのフォルダがリポジトリの中のフォルダで、ブランチにそのフォルダがないワークツリーには folder_missing の印が付く", async () => {
  const ctx = setup({ features: ["worktrees"] });
  // プロジェクトのフォルダ（<一時>/repo）の 1 つ上をリポジトリにする
  const top = path.dirname(ctx.project.repo_path);
  const { git } = gitRepo({ dir: top, files: { "repo/a.txt": "a\n", "b.txt": "b\n" } });
  git("checkout", "-q", "--orphan", "bare");
  git("rm", "-rq", "--cached", "repo");
  fs.rmSync(ctx.project.repo_path, { recursive: true, force: true });
  git("commit", "-qm", "repo なし");
  git("checkout", "-qf", "main");
  git("worktree", "add", "-q", path.join(tempDir(), "bare"), "bare");
  const worktrees = await list(ctx);
  assert.deepEqual(
    worktrees.map((w) => [w.main, w.branch, w.folder_missing]),
    [
      [true, "main", false],
      [false, "bare", true],
    ],
  );
});

test("選んだ元に、プロジェクトのフォルダがまだなければ、元の名前を出して断る（ブランチもフォルダも作らない）", async () => {
  const ctx = setup({ features: ["worktrees"] });
  const top = path.dirname(ctx.project.repo_path);
  const { git } = gitRepo({ dir: top, files: { "b.txt": "b\n" } });
  git("branch", "old");
  fs.mkdirSync(ctx.project.repo_path, { recursive: true });
  fs.writeFileSync(path.join(ctx.project.repo_path, "a.txt"), "a\n");
  git("add", "-A");
  git("commit", "-qm", "repo を足す");
  const res = await ctx.api("POST /api/projects/:projectId/git/worktrees", { params: { projectId: ctx.project.id }, body: { branch: "feat/x", base: { kind: "branch", ref: "refs/heads/old" } } });
  assert.equal(res.status, 400);
  assert.match(errorOf(res), /プロジェクトフォルダ（repo）が .*old.* にまだない/);
  assert.equal(git("branch", "--list", "feat/x").trim(), "");
  assert.equal((await list(ctx)).length, 1);
});
