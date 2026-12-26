// 使用容量の画面からワークツリーを消すとき、見えにくいもの（綴りの違う入れ子・別のリポジトリの入れ子・管理フォルダの中だけのもの・リンク・古い記録・読めないプロジェクト）を黙って失わない（実物の Git）
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import { errorOf, setup, until } from "@/app/core/testing/testServer";
import { checkStorage, removeFromStorage } from "@/features/storage/core/testing";
import { failingGit } from "@/foundation/core/testing/failingGit";
import { gitIn, gitRepo } from "@/foundation/core/testing/gitRepo";
import { tempDir } from "@/foundation/core/testing/tempDir";

type Setup = ReturnType<typeof open>;
const SOURCE = "worktrees.folders";

function open() {
  const t = setup({ features: ["worktrees"] });
  const { dir: repo, git } = gitRepo({ dir: t.project.repo_path, files: { "a.txt": "a\n", ".gitignore": "agents\n" } });
  const add = (branch: string, folder = path.join(`${repo}-worktrees`, branch)) => {
    git("worktree", "add", "-q", "-b", branch, folder);
    return fs.realpathSync(folder);
  };
  /** 別のリポジトリのプロジェクト */
  const another = (name: string) => {
    const { dir, git: run } = gitRepo({ files: { "b.txt": "b\n" } });
    return { project: t.store.projects.create({ name, repo_path: dir, provider: "claude" }), dir, git: run };
  };
  return { ...t, repo, git, add, another };
}
const detail = async (t: Setup) => (await t.api("GET /api/storage/kinds/:kind", { params: { kind: "worktrees" } })).body;
const row = async (t: Setup, root: string) => (await detail(t)).items.find((i) => i.id === root);
const purge = (t: Setup, ids: string[], between?: () => unknown) => removeFromStorage(t, SOURCE, "purge", ids, { between });
const removeDirectly = (t: Setup, folder: string) => t.api("POST /api/projects/:projectId/git/worktrees/remove", { params: { projectId: t.project.id }, body: { path: folder, force: true } });
const trashedOrigins = (t: Setup) => t.store.trash.ofKind("worktree").map((i) => i.origin);

/** 測り終えるのを待って、合計を返す */
async function measured(t: Setup) {
  await t.api("POST /api/storage/measure", { body: { kinds: ["worktrees"] } });
  const summary = async () => (await t.api("GET /api/storage")).body.kinds.find((k) => k.kind === "worktrees")!;
  await until(async () => !(await summary()).measuring, 10_000);
  return summary();
}

test("大文字・小文字の違う綴りで中に作ったものも、中のものとして扱う。外側だけでは消さず、外側の変更にも数えない", async () => {
  const t = open();
  const outer = t.add("Outer");
  const lower = path.join(path.dirname(outer), "outer");
  // 大文字・小文字を区別するディスクでは、違うフォルダになる
  if (!fs.existsSync(lower)) return;
  t.git("worktree", "add", "-q", "-b", "inner", path.join(lower, "sub/inner"));
  const inner = (await detail(t)).items.find((i) => i.label === "inner")!.id;
  assert.notEqual(path.relative(outer, inner), "sub/inner");
  fs.writeFileSync(path.join(inner, "new.txt"), "x");
  const facts = (await row(t, outer))!.facts;
  assert.ok(facts.includes("中に別のワークツリーが 1 個あります（一緒に選ぶと消せます）"));
  assert.equal(facts.some((f) => f.startsWith("コミットしていない変更")), false);
  assert.match((await purge(t, [outer]))?.details[0]?.reason ?? "", /中に、別の作業場所があるので消せません（inner）/);
  assert.match(errorOf(await removeDirectly(t, outer)), /先に中のものを片付けてください/);
  assert.ok(fs.existsSync(path.join(inner, "new.txt")));
  assert.equal(await purge(t, [outer, inner]), null);
  assert.equal(fs.existsSync(outer), false);
});

test("中にある別のリポジトリのワークツリーも、中のものとして扱う（画面の「消す」でも断る）", async () => {
  const t = open();
  const outer = t.add("outer");
  const other = t.another("別のもの");
  const inner = path.join(outer, "agents/inner");
  other.git("worktree", "add", "-q", "-b", "inner", inner);
  fs.writeFileSync(path.join(inner, "new.txt"), "x");
  assert.deepEqual((await checkStorage(t, SOURCE, [outer])).notes[0]?.items, ["outer"]);
  assert.match((await purge(t, [outer]))?.details[0]?.reason ?? "", /別の作業場所があるので消せません（inner）/);
  assert.match(errorOf(await removeDirectly(t, outer)), /別の作業場所があるので消せません（inner）/);
  assert.ok(fs.existsSync(path.join(inner, "new.txt")));
  assert.equal(await purge(t, [outer, inner]), null);
  assert.equal(fs.existsSync(outer), false);
});

test("サブモジュールの中だけのコミットがあるものは、確認に出し、完全に消すと頼んでもゴミ箱で止める", async () => {
  const t = open();
  const root = t.add("feat");
  const { dir: library } = gitRepo({ files: { "lib.txt": "x\n" } });
  gitIn(root)("-c", "protocol.file.allow=always", "submodule", "add", "-q", library, "vendor/lib");
  gitIn(root)("commit", "-q", "-m", "足す");
  assert.equal((await checkStorage(t, SOURCE, [root])).notes.some((n) => n.items.join().includes("サブモジュール")), false);
  const inside = gitIn(path.join(root, "vendor/lib"));
  inside("commit", "-q", "--allow-empty", "-m", "ここだけ");
  gitIn(root)("commit", "-qam", "進める");
  const left = "サブモジュール vendor/lib の、どこにも送っていないコミット 1 個";
  assert.ok((await checkStorage(t, SOURCE, [root])).notes.some((n) => n.items.includes(`feat: ${left}`)));
  assert.equal((await purge(t, [root]))?.details[0]?.reason, `${left}があるので、ゴミ箱に入れました`);
  assert.deepEqual(trashedOrigins(t), [root]);
});

test("途中の rebase が預かっている変更があるものは、完全に消すと頼んでもゴミ箱で止める", async () => {
  const t = open();
  const root = t.add("feat");
  const git = gitIn(root);
  fs.writeFileSync(path.join(root, "a.txt"), "feat\n");
  git("commit", "-qam", "こちら");
  fs.writeFileSync(path.join(t.repo, "a.txt"), "main\n");
  t.git("commit", "-qam", "あちら");
  fs.writeFileSync(path.join(root, ".gitignore"), "agents\nmine\n");
  assert.throws(() => git("rebase", "--autostash", t.git("rev-parse", "HEAD").trim()));
  const notice = await purge(t, [root]);
  assert.match(notice?.details[0]?.reason ?? "", /途中の rebase が預かっている変更があるので、ゴミ箱に入れました/);
  assert.deepEqual(trashedOrigins(t), [root]);
});

test("Docker の組の名前がほかのワークツリーと同じなら、下ろさずに理由を出す", async () => {
  const t = open();
  const [root, other] = [t.add("feat"), t.add("other")];
  const composed = (folder: string, start: number) =>
    t.store.worktreeEnvs.put({ path: folder, project_id: t.project.id, range_start: start, host: null, slots: [], compose_names: [{ dir: "", name: "app-feat" }], rewritten: [], issues: [], blocked: null });
  composed(root, 20100);
  composed(other, 20200);
  const downed = () => t.dockerFake.calls().some((c) => c.args.join(" ").includes("app-feat"));
  const notice = await removeFromStorage(t, SOURCE, "purge", [root], { options: ["docker"] });
  assert.match(notice?.details[0]?.reason ?? "", /Docker の組「app-feat」は、ほかのワークツリー（.*other）も使っているので残しました/);
  await until(() => t.worktreeCleanups.count() === 0);
  assert.deepEqual([fs.existsSync(root), downed()], [false, false]);
  await removeFromStorage(t, SOURCE, "purge", [other], { options: ["docker"] });
  await until(() => t.worktreeCleanups.count() === 0);
  assert.equal(downed(), true);
});

test("リンクに替えたワークツリーは、リンクだけを消さずに理由を出す", async () => {
  const t = open();
  const root = t.add("feat");
  const moved = path.join(tempDir({ real: true }), "feat");
  fs.renameSync(root, moved);
  fs.symlinkSync(moved, root);
  assert.equal((await row(t, root))?.blocked, `フォルダがリンクに替わっているので消せません（中身は ${moved}）`);
  await purge(t, [root]);
  assert.equal(fs.lstatSync(root).isSymbolicLink(), true);
});

test("別のリポジトリに同じ場所の古い記録があっても、いまあるワークツリーを、使っているプロジェクトの名前だけで出す", async () => {
  const t = open();
  const other = t.another("前のもの");
  const folder = path.join(tempDir({ real: true }), "same");
  // 前のもの → いまのもの、の順で同じ場所を使う
  other.git("worktree", "add", "-q", "-b", "old", folder);
  fs.rmSync(folder, { recursive: true });
  t.add("now", folder);
  // 古い記録のほうを先に読む順
  const swapped = path.join(tempDir({ real: true }), "swapped");
  t.add("stale", swapped);
  fs.rmSync(swapped, { recursive: true });
  other.git("worktree", "add", "-q", "-b", "live", swapped);
  const { items } = await detail(t);
  assert.deepEqual(items.map((r) => [r.id, r.label, r.facts[0]]).toSorted(), [[folder, "now", t.project.name], [swapped, "live", "前のもの"]].toSorted());
});

test("読めないプロジェクトがある間は、前に測った大きさを引き継ぐ。ディスクが外れていれば、その名前を出す", async () => {
  const t = open();
  const root = t.add("feat");
  fs.writeFileSync(path.join(root, "big.bin"), Buffer.alloc(500_000, 1));
  const before = (await measured(t)).bytes!;
  assert.ok(before >= 500_000);
  const repair = failingGit("*worktree\\ list*");
  const during = await measured(t);
  repair();
  assert.deepEqual([during.bytes, during.failed, during.errors], [before, false, 1]);
  t.store.projects.create({ name: "外付け", repo_path: "/Volumes/つないでいないディスク/app", provider: "claude" });
  const { notes, items } = await detail(t);
  assert.deepEqual(notes, ["「外付け」のワークツリーは、ディスク「つないでいないディスク」が見えないので出していません。"]);
  assert.equal(items.length, 1);
  assert.equal((await measured(t)).errors, 0);
});

test("1 個のブランチを読めなくても、確認は出る。読めなかったものは残し、ほかは消す", async () => {
  const t = open();
  const [broken, fine] = [t.add("broken"), t.add("fine")];
  const repair = failingGit("for-each-ref*refs/heads/broken");
  const { notes } = await checkStorage(t, SOURCE, [broken, fine]);
  assert.deepEqual(notes.find((n) => n.text.startsWith("ブランチの先を調べられませんでした"))?.items, ["broken"]);
  const notice = await purge(t, [broken, fine], repair);
  assert.deepEqual(notice?.details.map((d) => [d.label, d.reason]), [["broken", "失うものを確かめられなかったので残しました"]]);
  assert.deepEqual([fs.existsSync(broken), fs.existsSync(fine)], [true, false]);
});
