// 使用容量の画面からワークツリーを消すとき、そこを使っているもの（Docker の組・待っている再開・ターミナル・移る予約・ほかのプロジェクト）の扱い（実物の Git）
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import { setup, until } from "@/app/core/testing/testServer";
import { checkStorage, removeFromStorage } from "@/features/storage/core/testing";
import { failingGit } from "@/foundation/core/testing/failingGit";
import { gitIn, gitRepo } from "@/foundation/core/testing/gitRepo";

type Setup = ReturnType<typeof open>;
const SOURCE = "worktrees.folders";
const DAY = 86_400_000;

function open(features: Parameters<typeof setup>[0] = { features: ["worktrees"] }) {
  const t = setup(features);
  const { dir: repo, git } = gitRepo({ dir: t.project.repo_path, files: { "a.txt": "a\n", "sub/b.txt": "b\n" } });
  const add = (branch: string, folder = path.join(`${repo}-worktrees`, branch)) => {
    git("worktree", "add", "-q", "-b", branch, folder);
    return fs.realpathSync(folder);
  };
  const chatIn = (root: string) => t.store.chats.create({ project_id: t.project.id, title: "使っているチャット", provider: "claude", status: "completed", worktree_path: root });
  const composed = (folder: string, project_id: number, start: number, name: string) =>
    t.store.worktreeEnvs.put({ path: folder, project_id, range_start: start, host: null, slots: [], compose_names: [{ dir: "", name }], rewritten: [], issues: [], blocked: null });
  return { ...t, repo, git, add, chatIn, composed };
}
const rowOf = async (t: Setup, root: string) => (await t.api("GET /api/storage/kinds/:kind", { params: { kind: "worktrees" } })).body.items.find((i) => i.id === root);

test("同じワークツリーを使うプロジェクトの全部から Docker の組を集めて選択に出し、選んだら全部を下ろして、ポートの範囲も空ける", async () => {
  const t = open();
  const root = t.add("feat");
  // リポジトリの中のフォルダを開いているプロジェクトでは、作業場所のパスも覚えの行も違う
  const sub = t.store.projects.create({ name: "中のフォルダ", repo_path: path.join(t.repo, "sub"), provider: "claude" });
  t.composed(root, t.project.id, 20100, "app-feat");
  t.composed(path.join(root, "sub"), sub.id, 20200, "sub-feat");
  const { options } = await checkStorage(t, SOURCE, [root]);
  assert.deepEqual(options.map((o) => [o.id, o.note?.split("。")[0]]), [["docker", "app-feat、sub-feat"]]);
  assert.equal(await removeFromStorage(t, SOURCE, "purge", [root], { options: ["docker"] }), null);
  await until(() => t.worktreeCleanups.count() === 0);
  const downs = t.dockerFake.calls().map((c) => c.args.join(" "));
  for (const name of ["app-feat", "sub-feat"]) assert.ok(downs.some((line) => line.includes(name)), `${name} を下ろしていません: ${downs.join(" / ")}`);
  assert.deepEqual([t.store.worktreeEnvs.list(t.project.id), t.store.worktreeEnvs.list(sub.id)], [[], []]);
});

test("Docker を選ばなければ、組には触らない", async () => {
  const t = open();
  const root = t.add("feat");
  t.composed(root, t.project.id, 20100, "app-feat");
  assert.equal(await removeFromStorage(t, SOURCE, "purge", [root]), null);
  await until(() => t.worktreeCleanups.count() === 0);
  assert.equal(t.dockerFake.calls().some((c) => c.args.join(" ").includes("app-feat")), false);
});

test("使っていたチャットの待っている再開は取り消す（本体で続きを始めない）", async () => {
  const t = open();
  const root = t.add("feat");
  const chat = t.chatIn(root);
  t.provider.usageLimits = [new Date(Date.now() + DAY).toISOString()];
  await t.api("POST /api/chats/:chatId/messages", { params: { chatId: chat.id }, body: { text: "続けて" } });
  await until(() => t.runner.stoppedWork(chat.id) !== null && !t.runner.isBusy(chat.id));
  assert.equal(await removeFromStorage(t, SOURCE, "trash", [root]), null);
  assert.equal(t.store.chats.get(chat.id)?.worktree_path, null);
  assert.equal(t.runner.stoppedWork(chat.id), null);
});

test("中で開いているターミナルは、数を見せて閉じる。外のものは残す", async () => {
  const t = open({ features: ["worktrees", "terminal"] });
  const root = t.add("feat");
  const start = (key: string, cwd: string) => t.call("POST", "/api/terminals", { key, cwd, cols: 80, rows: 24, owner: "wc:1", start: null, meta: { project_id: t.project.id, title: key } });
  await start("inside", root);
  await start("outside", t.repo);
  const { notes } = await checkStorage(t, SOURCE, [root]);
  assert.ok(notes.some((n) => n.text === "開いているターミナル 1 個を閉じます。"));
  assert.equal(await removeFromStorage(t, SOURCE, "trash", [root]), null);
  assert.deepEqual((await t.api("GET /api/terminals")).body.map((x) => x.key), ["outside"]);
});

test("ここへ移る予約をしているチャットがある間は消せず、チャットの名前を出す", async () => {
  const t = open({ features: ["workplaceMove", "worktrees"] });
  const root = t.add("there");
  const chat = t.store.chats.create({ project_id: t.project.id, title: "移るチャット", provider: "claude", status: "completed" });
  const release = t.provider.hold();
  await t.api("POST /api/chats/:chatId/messages", { params: { chatId: chat.id }, body: { text: "先の作業" } });
  await until(() => t.runner.isBusy(chat.id));
  await t.runner.reserveMove(chat.id, { to: { kind: "existing", path: root }, carry: false }, () => ({ text: "続けて" }));
  assert.equal((await rowOf(t, root))?.blocked, "チャット「移るチャット」がここへ移る予約をしています。先に予約をやめてください");
  await t.runner.cancelReservations([chat.id]);
  assert.equal((await rowOf(t, root))?.blocked, null);
  release();
  await until(() => !t.runner.isBusy(chat.id));
});

test("ゴミ箱のプロジェクトのフォルダになっているものは消せない（同じリポジトリの、ほかのプロジェクトから見えていても）", async () => {
  const t = open();
  const root = t.add("home");
  const other = t.store.projects.create({ name: "戻すかもしれない", repo_path: root, provider: "claude" });
  t.store.projects.setTrashed(other.id, new Date().toISOString());
  assert.equal((await rowOf(t, root))?.blocked, "ゴミ箱のプロジェクト「戻すかもしれない」のフォルダにしています。先に、プロジェクトを戻すか、ゴミ箱から完全に消してください");
  const notice = await removeFromStorage(t, SOURCE, "purge", [root]);
  assert.match(notice?.details[0]?.reason ?? "", /ゴミ箱のプロジェクト/);
  assert.ok(fs.existsSync(path.join(root, "a.txt")));
});

test("確かめのあとでブランチが消えて、どこにもなくなったコミットは、完全に消すと頼んでもゴミ箱で止める", async () => {
  const t = open();
  const root = t.add("lost");
  gitIn(root)("commit", "-q", "--allow-empty", "-m", "ここだけ");
  gitIn(root)("checkout", "-q", "--detach");
  // 確かめのときは、ブランチ lost に同じコミットがある
  const notice = await removeFromStorage(t, SOURCE, "purge", [root], { between: () => t.git("branch", "-D", "lost") });
  assert.equal(notice?.details[0]?.reason, "どこにもないコミット 1 個があるので、ゴミ箱に入れました");
  assert.deepEqual(t.store.trash.ofKind("worktree").map((i) => i.origin), [root]);
});

test("Git が答えない間は「もうありませんでした」とせずに残し、一覧にもそのことを出す", async () => {
  const t = open();
  const root = t.add("feat");
  let repair = () => {};
  const notice = await removeFromStorage(t, SOURCE, "purge", [root], { between: () => void (repair = failingGit("*worktree\\ list*")) });
  assert.match(notice?.details[0]?.reason ?? "", /Git が答えなくて確かめられなかったので残しました/);
  const { notes } = (await t.api("GET /api/storage/kinds/:kind", { params: { kind: "worktrees" } })).body;
  assert.match(notes.join(), /のワークツリーは、Git が答えなかったので出していません/);
  repair();
  assert.ok(fs.existsSync(root));
});

test("読めないワークツリーが 1 つあっても、ほかは一覧に出て測れる。読めないものは理由を出して消さない", async () => {
  const t = open();
  const [fine, closed] = [t.add("fine"), t.add("closed")];
  fs.chmodSync(closed, 0o000);
  try {
    const rows = (await t.api("GET /api/storage/kinds/:kind", { params: { kind: "worktrees" } })).body.items;
    assert.deepEqual(rows.map((r) => [r.id, r.blocked === null]).toSorted(), [[closed, false], [fine, true]]);
    await t.api("POST /api/storage/measure", { body: { kinds: ["worktrees"] } });
    const summary = async () => (await t.api("GET /api/storage")).body.kinds.find((k) => k.kind === "worktrees")!;
    await until(async () => !(await summary()).measuring, 10_000);
    assert.equal((await summary()).failed, false);
  } finally {
    fs.chmodSync(closed, 0o755);
  }
});
