// 画面からチャットの作業場所を移す API のうち、持っていった変更の控えと、移せなかったときに作ったワークツリーを消してよいかの確かめ
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { onTestFinished, test } from "vitest";
import { setup } from "@/app/core/testing/testServer";
import { failingGit } from "@/foundation/core/testing/failingGit";
import { addSubmodule, commitFile, gitIn } from "@/foundation/core/testing/gitRepo";
import { workplaceMoveNote } from "@shared/workplaceMove/workplaceMoves";
import { chatOf, eventsOf } from "@/features/chat/core/testing";
import { mainChat, moveWorkplace } from "@/features/workplaceMove/core/testing";

type Ctx = ReturnType<typeof setup>;

async function movable(files: Record<string, string>) {
  const ctx = setup({ features: ["workplaceMove", "terminal", "worktrees"] });
  const chatId = await mainChat(ctx, files);
  const { repo_path: repo } = ctx.project;
  return { ctx, chatId, repo, git: gitIn(repo), write: (name: string, text: string) => fs.writeFileSync(path.join(repo, name), text) };
}

/** 変更を持って新しいワークツリーへ移す */
const moveTo = (ctx: Ctx, chatId: number, branch: string, base?: string) =>
  moveWorkplace(ctx, chatId, { worktree_path: null, new_worktree_branch: branch, carry: true, ...(base ? { new_worktree_base: { kind: "branch", ref: base } } : {}) });

const backups = (git: ReturnType<typeof gitIn>) => git("for-each-ref", "--format=%(objectname)", "refs/kickoff/carry/").split("\n").filter(Boolean);

test("移した先のマージの決まり（merge=ours）で変更が入らなかったら、そのファイルを会話と返事に挙げ、退避を一覧に残す", async () => {
  const { ctx, chatId, repo, git, write } = await movable({ ".gitattributes": "lock.txt merge=ours\n", "lock.txt": "1\n2\n3\n4\n5\n", "a.txt": "a\n" });
  git("config", "merge.ours.driver", "true");
  git("switch", "-q", "-c", "theirs");
  commitFile(repo, "lock.txt", "theirs\n2\n3\n4\n5\n", "theirs");
  git("switch", "-q", "main");
  write("lock.txt", "1\n2\n3\n4\nmine\n");
  write("a.txt", "mine\n");
  const res = await moveTo(ctx, chatId, "feat/ours", "refs/heads/theirs");
  assert.equal(res.status, 200);
  assert.deepEqual([res.body.carry?.untaken, res.body.carry?.unresolved, res.body.carry?.unstaged], [["lock.txt"], [], false]);
  assert.equal(fs.readFileSync(path.join(res.body.chat.worktree_path!, "a.txt"), "utf8"), "mine\n");
  assert.equal(git("show", "stash@{0}:lock.txt"), "1\n2\n3\n4\nmine\n");
  assert.deepEqual(backups(git), [res.body.carry?.backup]);
});

test("そのまま入ったときも控えを残す（退避の一覧には残さない）", async () => {
  const { ctx, chatId, git, write } = await movable({ "a.txt": "a\n" });
  write("a.txt", "mine\n");
  const res = await moveTo(ctx, chatId, "feat/clean");
  assert.deepEqual([res.status, res.body.carry, git("stash", "list")], [200, null, ""]);
  const [sha] = backups(git);
  assert.equal(git("show", `${sha}:a.txt`), "mine\n");
});

/** 同じリポジトリの、ほかのプロジェクト */
const otherProject = (ctx: Ctx, repo_path: string) => ctx.store.projects.create({ name: "別", repo_path, provider: "claude" });

const TOUCHED: [string, (ctx: Ctx, wt: string) => unknown][] = [
  ["変更した", (_ctx, wt) => fs.writeFileSync(path.join(wt, "a.txt"), "ほかの変更\n")],
  ["新しいファイルを足した", (_ctx, wt) => fs.writeFileSync(path.join(wt, "other.txt"), "ほか\n")],
  ["無視しているファイルを足した", (_ctx, wt) => fs.writeFileSync(path.join(wt, "secret.env"), "ほか\n")],
  ["同じコミットのほかのブランチに切り替えた", (_ctx, wt) => void gitIn(wt)("switch", "-q", "-c", "feat/keep")],
  ["コミットした", (_ctx, wt) => commitFile(wt, "other.txt", "ほか\n", "ほか")],
  ["持っていった変更をさらに書き換えた", (_ctx, wt) => fs.writeFileSync(path.join(wt, "b.txt"), "もっと\n")],
  ["持っていった変更をそのままコミットした", (_ctx, wt) => void gitIn(wt)("commit", "-q", "-am", "mine")],
  ["様子を読めなくなった", (_ctx, wt) => fs.writeFileSync(path.join(wt, ".git"), "こわれた\n")],
  ["別のプロジェクトのチャットの作業場所になった", (ctx, wt) => void ctx.store.chats.create({ project_id: otherProject(ctx, path.join(ctx.project.repo_path, "app")).id, provider: "claude", title: "ほか", status: "completed", worktree_path: wt })],
  ["別のプロジェクトのフォルダになった", (ctx, wt) => void otherProject(ctx, wt)],
  ["ターミナルを開いた", (ctx, wt) => ctx.call("POST", "/api/terminals", { key: "t1", cwd: wt, cols: 80, rows: 24, owner: "wc:1", start: null, meta: { project_id: ctx.project.id, title: "zsh" } })],
  ["作ったブランチを元に、ほかのチャットが移る予約をした", (ctx) => void (ctx.moveBases.reservedBy = async (_repo, refs) => (refs.includes("refs/heads/feat/used") ? { chat: "ほか", ref: refs[0] } : null))],
  ["ほかのチャットの作業場所になった", (ctx, wt) => void ctx.store.chats.create({ project_id: ctx.project.id, provider: "claude", title: "ほか", status: "completed", worktree_path: wt })],
];

for (const [name, touch] of TOUCHED) {
  test(`移せなかったとき、作ったワークツリーをその間にほかの人が使っていたら（${name}）、消さずに残して知らせる。持っていった変更は元の場所へ戻す`, async () => {
    const { ctx, chatId, repo, git, write } = await movable({ "a.txt": "a\n", "b.txt": "b\n", ".gitignore": "*.env\n" });
    write("b.txt", "mine\n");
    let wt = "";
    ctx.provider.onCopy = async () => {
      wt = git("worktree", "list", "--porcelain").match(/^worktree (.*feat-used)$/m)?.[1] ?? "";
      await touch(ctx, wt);
    };
    ctx.provider.copyError = "壊れています";
    const res = await moveTo(ctx, chatId, "feat/used");
    assert.equal(res.status, 400);
    assert.match(res.body.error, /会話を新しいセッションに写せなかった[\s\S]*移すために作ったワークツリー（feat\/used）は[\s\S]*消さずに残しました/);
    assert.ok(fs.existsSync(wt));
    assert.match(git("branch", "--list", "feat/used"), /feat\/used/);
    assert.equal(fs.readFileSync(path.join(repo, "b.txt"), "utf8"), "mine\n");
    assert.equal((await chatOf(ctx, chatId)).worktree_path, null);
    const notices = (await eventsOf(ctx, chatId)).flatMap((e) => (e.type === "notice" ? [e.data.message] : []));
    assert.equal(notices.filter((m) => m.includes("消さずに残しました")).length, 1);
  });
}

/** 書き込めないフォルダの中に新しいファイルがある（git stash は成功と答えるが、外せずに元の場所にも残る） */
async function unwritable() {
  const t = await movable({ "a.txt": "a\n", "ro/t.txt": "t\n" });
  t.write("a.txt", "mine\n");
  t.write("ro/new.txt", "new\n");
  const folder = path.join(t.repo, "ro");
  fs.chmodSync(folder, 0o555);
  onTestFinished(() => fs.chmodSync(folder, 0o755));
  return t;
}

test("元の場所から外せなかった新しいファイルは、両方にあることを区切りに残す", async () => {
  const { ctx, chatId, repo } = await unwritable();
  const res = await moveTo(ctx, chatId, "feat/copies");
  assert.equal(res.status, 200);
  assert.equal(fs.readFileSync(path.join(res.body.chat.worktree_path!, "ro/new.txt"), "utf8"), "new\n");
  assert.ok(fs.existsSync(path.join(repo, "ro/new.txt")));
  const moved = (await eventsOf(ctx, chatId)).findLast((e) => e.type === "workplace_moved");
  assert.deepEqual(moved?.type === "workplace_moved" && moved.data.copies_left, ["ro/new.txt"]);
});

test("外せなかった新しいファイルがあるまま移せなかったとき、中身がそろっていれば戻せたものとし、退避を消す", async () => {
  const { ctx, chatId, repo, git } = await unwritable();
  ctx.provider.copyError = "壊れています";
  const res = await moveTo(ctx, chatId, "feat/copies");
  assert.equal(res.status, 400);
  assert.doesNotMatch(res.body.error, /戻せませんでした/);
  assert.deepEqual([fs.readFileSync(path.join(repo, "a.txt"), "utf8"), git("stash", "list")], ["mine\n", ""]);
});

test("移せず、元の場所へ戻せたかも調べられなければ、退避を消さずに残して知らせる", async () => {
  const { ctx, chatId, git, write } = await movable({ "a.txt": "a\n" });
  write("a.txt", "mine\n");
  let pass = () => {};
  ctx.provider.onCopy = () => void (pass = failingGit("*stash*apply*", "*restore*", "*diff*"));
  ctx.provider.copyError = "壊れています";
  const res = await moveTo(ctx, chatId, "feat/unsure");
  pass();
  assert.equal(res.status, 400);
  assert.match(res.body.error, /元の場所へ戻せませんでした/);
  assert.equal(git("show", "stash@{0}:a.txt"), "mine\n");
});

test("ステージの状態を戻せないとき、ステージだけにあった中身が入らなかったファイルを挙げ、全部入ったとは伝えない", async () => {
  const { ctx, chatId, repo, git, write } = await movable({ "a.txt": "1\n2\n3\n", "b.txt": "b\n" });
  git("switch", "-q", "-c", "theirs");
  commitFile(repo, "a.txt", "1\ntheirs\n3\n", "theirs");
  git("switch", "-q", "main");
  write("a.txt", "1\nstaged\n3\n");
  git("add", "a.txt");
  write("a.txt", "1\n2\n3\n");
  write("b.txt", "mine\n");
  const res = await moveTo(ctx, chatId, "feat/stage", "refs/heads/theirs");
  assert.equal(res.status, 200);
  assert.deepEqual([res.body.carry?.stage_only, res.body.carry?.unstaged, res.body.carry?.unresolved], [["a.txt"], true, []]);
  assert.equal(git("show", `${res.body.carry?.backup}^2:a.txt`), "1\nstaged\n3\n");
  const moved = (await eventsOf(ctx, chatId)).findLast((e) => e.type === "workplace_moved");
  assert.ok(moved?.type === "workplace_moved");
  const note = workplaceMoveNote(moved.data);
  assert.doesNotMatch(note, /全部入りました/);
  assert.match(note, /その中身は入っていません: a\.txt。/);
});

test("移せなかったとき、待つ間にほかのチャットが書き換えたファイルがあっても、ほかの変更は（ステージの状態ごと）元の場所へ戻す", async () => {
  const { ctx, chatId, repo, git, write } = await movable({ "a.txt": "a\n", "b.txt": "b\n", "c.txt": "c\n" });
  write("a.txt", "mine\n");
  write("b.txt", "mine\n");
  git("add", "b.txt");
  ctx.provider.onCopy = () => write("a.txt", "ほか\n");
  ctx.provider.copyError = "壊れています";
  const res = await moveTo(ctx, chatId, "feat/back");
  assert.equal(res.status, 400);
  assert.match(res.body.error, /戻らなかったファイル: a\.txt/);
  assert.equal(fs.readFileSync(path.join(repo, "a.txt"), "utf8"), "ほか\n");
  assert.equal(git("status", "--porcelain"), " M a.txt\nM  b.txt\n");
  assert.equal(git("show", "stash@{0}:a.txt"), "mine\n");
});

test("移せなかったとき、待つ間にほかのチャットがステージした中身があれば、戻すために捨てない", async () => {
  const { ctx, chatId, git, write } = await movable({ "a.txt": "a\n", "c.txt": "c\n" });
  write("a.txt", "mine\n");
  ctx.provider.onCopy = () => {
    write("a.txt", "ほか\n");
    write("c.txt", "ほか\n");
    git("add", "c.txt");
    write("c.txt", "c\n");
  };
  ctx.provider.copyError = "壊れています";
  assert.equal((await moveTo(ctx, chatId, "feat/back")).status, 400);
  assert.equal(git("show", ":c.txt"), "ほか\n");
  assert.equal(git("show", "stash@{0}:a.txt"), "mine\n");
});

test("移せなかったとき、待つ間にほかのチャットが関係のないファイルをステージしていても、それを残したまま、持っていった変更を全部戻す", async () => {
  const { ctx, chatId, git, write } = await movable({ "a.txt": "a\n", "b.txt": "b\n", "m.txt": "m\n" });
  write("a.txt", "staged\n");
  write("add.txt", "add\n");
  git("add", "-A");
  git("rm", "-q", "b.txt");
  write("a.txt", "mine\n");
  write("new.txt", "new\n");
  const before = git("status", "--porcelain");
  ctx.provider.onCopy = () => {
    write("m.txt", "ほか\n");
    git("add", "m.txt");
  };
  ctx.provider.copyError = "壊れています";
  const res = await moveTo(ctx, chatId, "feat/back");
  assert.equal(res.status, 400);
  assert.doesNotMatch(res.body.error, /戻せませんでした/);
  git("reset", "-q", "m.txt");
  git("checkout", "-q", "m.txt");
  assert.deepEqual([git("status", "--porcelain"), git("show", ":a.txt"), git("stash", "list")], [before, "staged\n", ""]);
});

for (const staged of [false, true]) {
  test(`移せなかったとき、持っていった新しいファイルの上のフォルダと同じ名前のファイルを、ほかのチャットが作っていたら、消さずに退避を残して知らせる（${staged ? "どちらもステージした" : "どちらもステージしていない"}）`, async () => {
    const { ctx, chatId, repo, git, write } = await movable({ "a.txt": "a\n", "m.txt": "m\n" });
    fs.mkdirSync(path.join(repo, "foo"));
    write("foo/x", "mine\n");
    if (staged) git("add", "foo/x");
    ctx.provider.onCopy = () => {
      fs.rmSync(path.join(repo, "foo"), { recursive: true, force: true });
      write("foo", "ほか\n");
      write("m.txt", "ほか\n");
      if (staged) git("add", "-A");
    };
    ctx.provider.copyError = "壊れています";
    const res = await moveTo(ctx, chatId, "feat/back");
    assert.equal(res.status, 400);
    assert.match(res.body.error, /戻らなかったファイル: foo\/x/);
    assert.equal(fs.readFileSync(path.join(repo, "foo"), "utf8"), "ほか\n");
    if (staged) assert.equal(git("show", ":foo"), "ほか\n");
    assert.equal(git("show", `stash@{0}${staged ? "" : "^3"}:foo/x`), "mine\n");
  });
}

test("移せなかったとき、ほかのチャットのステージを残して戻しても、ステージしたサブモジュールの指す先が外れない", async () => {
  const { ctx, chatId, repo, git, write } = await movable({ "a.txt": "a\n", "m.txt": "m\n" });
  const sub = addSubmodule(repo, "lib");
  commitFile(sub.dir, "in.txt", "進めた\n", "sub");
  git("add", "lib");
  write("a.txt", "mine\n");
  const before = git("status", "--porcelain");
  assert.match(before, /^M {2}lib$/m);
  ctx.provider.onCopy = () => {
    write("m.txt", "ほか\n");
    git("add", "m.txt");
  };
  ctx.provider.copyError = "壊れています";
  assert.equal((await moveTo(ctx, chatId, "feat/back")).status, 400);
  git("reset", "-q", "m.txt");
  git("checkout", "-q", "m.txt");
  assert.equal(git("status", "--porcelain"), before);
});

test("移せなかったとき、ほかのチャットが 1 つのファイルを書き換えていても、指す先を変えたフォルダへのリンクは元の場所へ戻す", async () => {
  const { ctx, chatId, repo, git, write } = await movable({ "a.txt": "a\n" });
  for (const folder of ["one", "two"]) {
    fs.mkdirSync(path.join(repo, folder));
    commitFile(repo, `${folder}/in.txt`, "in\n", folder);
  }
  const link = path.join(repo, "link");
  fs.symlinkSync("one", link);
  git("add", "link");
  git("commit", "-q", "-m", "link");
  fs.unlinkSync(link);
  fs.symlinkSync("two", link);
  write("a.txt", "mine\n");
  ctx.provider.onCopy = () => write("a.txt", "ほか\n");
  ctx.provider.copyError = "壊れています";
  const res = await moveTo(ctx, chatId, "feat/back");
  assert.match(res.body.error, /戻らなかったファイル: a\.txt/);
  assert.doesNotMatch(res.body.error, /link/);
  assert.equal(fs.readlinkSync(link), "two");
});
