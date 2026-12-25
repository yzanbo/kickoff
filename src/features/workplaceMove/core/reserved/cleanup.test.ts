// アプリが途中で終了したあとの片付け: 控え（work）だけから、変更を元へ戻し、作りかけを消す・残すを決める
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import { setup } from "@/app/core/testing/testServer";
import { failingGit } from "@/foundation/core/testing/failingGit";
import { commitFile, gitIn } from "@/foundation/core/testing/gitRepo";
import { worktreePathFor } from "@/foundation/core/workplace/worktrees";
import { chatOf } from "@/features/chat/core/testing";
import { mainChat } from "@/features/workplaceMove/core/testing";
import { cleanupForRetry, cleanupWork, leaveWork } from "./cleanup";
import { makeSteps } from "./run";
import { readWork, type MoveWork } from "./work";

const BRANCH = "feat/x";
const CLEAN = { note: null, done: true };

interface Crash {
  change?: (repo: string) => void;
  carry?: boolean;
  /** 控えたところで終了したことにするか */
  stopAt?: (work: MoveWork) => boolean;
}

/** 用意の手順を流し、アプリが終了したことにする（undo を呼ばない）。控えは、行に保存したのと同じ形で読み直す */
async function crashed(files: Record<string, string>, { change = () => {}, carry = true, stopAt = () => false }: Crash = {}) {
  const ctx = setup({ features: ["workplaceMove", "terminal", "worktrees"] });
  const chat = await chatOf(ctx, await mainChat(ctx, files));
  const { project } = ctx;
  const repo = project.repo_path;
  const git = gitIn(repo);
  change(repo);
  const folder = await worktreePathFor(repo, BRANCH);
  /** 作ったワークツリーへ移る予約をしている、ほかのチャット */
  const moving = { by: null as string | null };
  /** 予約の元のブランチを調べる所の失敗 */
  const broken = { bases: false };
  const reservedBy = async () => {
    if (broken.bases) throw new Error("読めません");
    return null;
  };
  const deps = { store: ctx.store, terminals: () => null, moveBases: { reservedBy, movingTo: () => moving.by }, workplace: ctx.k.workplace, now: () => 0 };
  let saved = "null";
  const save = (work: MoveWork | null) => {
    saved = JSON.stringify(work);
    if (work && stopAt(work)) throw new Error("ここで終了した");
  };
  const steps = makeSteps(deps, { chat, project, branch: BRANCH, folder, base: () => null, onlyNew: true, fromDir: repo, carry }, { save });
  await steps.before().catch((e: unknown) => assert.match(String(e), /ここで終了した/));
  const work = readWork(JSON.parse(saved));
  assert.ok(work);
  return {
    ctx,
    chatId: chat.id,
    repo,
    git,
    folder,
    work,
    moving,
    broken,
    lockFile: () => path.join(gitIn(folder)("rev-parse", "--absolute-git-dir").trim(), "locked"),
    retry: (branch: string, change: Partial<MoveWork> = {}) => cleanupForRetry(deps, { repo_path: repo }, { ...work, ...change }, branch),
    clean: (change: Partial<MoveWork> = {}, repoPath = repo) => cleanupWork(deps, { repo_path: repoPath }, { ...work, ...change }),
    branches: () => git("branch", "--list", BRANCH).trim(),
    read: (name: string) => fs.readFileSync(path.join(repo, name), "utf8"),
  };
}

test("用意が済んだところで終了した: 持っていった変更を元へ戻し（消したファイルは消えたまま・新しいファイルも戻る）、ワークツリーとブランチを消す。もう一度片付けても同じ", async () => {
  const t = await crashed(
    { "a.txt": "a\n", "gone.txt": "g\n" },
    {
      change: (repo) => {
        fs.writeFileSync(path.join(repo, "a.txt"), "mine\n");
        fs.writeFileSync(path.join(repo, "new.txt"), "new\n");
        // ステージしたあとに消したファイル（退避の中身だけからは、消したことが分からない）
        fs.writeFileSync(path.join(repo, "gone.txt"), "changed\n");
        gitIn(repo)("add", "gone.txt");
        fs.rmSync(path.join(repo, "gone.txt"));
      },
    },
  );
  assert.equal(t.read("a.txt"), "a\n");
  assert.deepEqual(await t.clean(), CLEAN);
  assert.deepEqual([t.read("a.txt"), t.read("new.txt"), fs.existsSync(path.join(t.repo, "gone.txt"))], ["mine\n", "new\n", false]);
  assert.deepEqual([t.git("stash", "list"), t.branches(), fs.existsSync(t.folder)], ["", "", false]);
  assert.deepEqual(await t.clean(), CLEAN);
});

test("作る前に控えたところで終了した: 何も消さずに済む（同じ名前でやり直せる）", async () => {
  const t = await crashed({ "a.txt": "a\n" }, { stopAt: () => true });
  assert.deepEqual([t.work.ready, await t.clean(), t.branches()], [false, CLEAN, ""]);
});

test("ブランチだけ作って終了した: 元のコミットのままなら消し、コミットが進んでいれば残して知らせる", async () => {
  const t = await crashed({ "a.txt": "a\n" }, { stopAt: () => true });
  t.git("branch", BRANCH);
  assert.deepEqual([await t.clean(), t.branches()], [CLEAN, ""]);
  t.git("switch", "-q", "-c", BRANCH);
  commitFile(t.repo, "a.txt", "ほか\n", "ほか");
  t.git("switch", "-q", "main");
  assert.match((await t.clean()).note ?? "", /消さずに残しました/);
  assert.notEqual(t.branches(), "");
});

test("取り出している途中で切れたワークツリー（initializing のロック）は、中身が足りなくても消す", async () => {
  const t = await crashed({ "a.txt": "a\n", "b.txt": "b\n" }, { stopAt: () => true });
  t.git("worktree", "add", "-q", "-b", BRANCH, t.folder);
  fs.rmSync(path.join(t.folder, "b.txt"));
  fs.writeFileSync(path.join(gitIn(t.folder)("rev-parse", "--absolute-git-dir").trim(), "locked"), "initializing");
  assert.deepEqual([await t.clean(), t.branches(), fs.existsSync(t.folder)], [CLEAN, "", false]);
});

test("用意の途中のワークツリー: Kickoff が写したものだけなら消し、ほかのファイルがあれば残して知らせる", async () => {
  const t = await crashed({ "a.txt": "a\n", ".gitignore": "node_modules/\n*.log\n" }, { stopAt: () => true });
  t.git("worktree", "add", "-q", "-b", BRANCH, t.folder);
  fs.mkdirSync(path.join(t.folder, "node_modules"));
  fs.writeFileSync(path.join(t.folder, "node_modules", "half.js"), "");
  fs.writeFileSync(path.join(t.folder, "mine.log"), "ほか\n");
  assert.match((await t.clean()).note ?? "", /消さずに残しました/);
  fs.rmSync(path.join(t.folder, "mine.log"));
  assert.deepEqual([await t.clean(), fs.existsSync(t.folder)], [CLEAN, false]);
});

test("用意が済んだあとで手を入れていれば、残して知らせる。使っているチャットがあるときも残す", async () => {
  const t = await crashed({ "a.txt": "a\n" }, { carry: false });
  assert.equal(t.work.ready, true);
  fs.writeFileSync(path.join(t.folder, "a.txt"), "ほか\n");
  assert.match((await t.clean()).note ?? "", /消さずに残しました/);
  fs.writeFileSync(path.join(t.folder, "a.txt"), "a\n");
  t.ctx.store.chats.write(t.chatId, { worktree_path: t.folder });
  assert.match((await t.clean()).note ?? "", /消さずに残しました/);
  t.ctx.store.chats.write(t.chatId, { worktree_path: null });
  t.moving.by = "ほかのチャット";
  assert.match((await t.clean()).note ?? "", /消さずに残しました/);
  t.moving.by = null;
  assert.deepEqual([await t.clean(), t.branches()], [CLEAN, ""]);
});

test("作ったワークツリーを別のブランチに切り替えて使っていれば、中身が同じでも残して知らせる", async () => {
  const t = await crashed({ "a.txt": "a\n" }, { carry: false });
  gitIn(t.folder)("switch", "-q", "-c", "feat/other");
  // 切り替えただけなら用意が済む前と見分けが付かないので、どちらの段階でも残す
  for (const change of [{}, { ready: false, mark: null }]) assert.match((await t.clean(change)).note ?? "", /消さずに残しました/);
  assert.ok(fs.existsSync(t.folder));
});

test("退避やワークツリーを調べられなければ、済んだことにせず、あとでもう一度片付ける", async () => {
  const t = await crashed({ "a.txt": "a\n" }, { change: (repo) => fs.writeFileSync(path.join(repo, "a.txt"), "mine\n") });
  const passStash = failingGit("*stash*");
  const stash = await t.clean();
  assert.deepEqual([stash.done, /退避「kickoff-carry-[^」]+」を調べられませんでした/.test(stash.note ?? "")], [false, true], stash.note ?? "");
  passStash();
  const passList = failingGit("*worktree\\ list*");
  assert.deepEqual(await t.clean({ carry: null }), { note: "移すために作ったワークツリー（feat/x）を調べられませんでした", done: false });
  passList();
  assert.deepEqual([await t.clean(), t.read("a.txt"), fs.existsSync(t.folder)], [CLEAN, "mine\n", false]);
});

test("もうあるブランチを取り出したワークツリー: 用意が済んだもの・手が入ったもの・もとからあったものは残し、作りかけだけを消す。ブランチはいつも残す", async () => {
  const t = await crashed({ "a.txt": "a\n" }, { carry: false });
  const making = { how: "checked_out", ready: false, mark: null } as const;
  for (const change of [{ how: "checked_out" }, { how: "reused", sha: null }] as const) assert.match((await t.clean(change)).note ?? "", /もとからあるブランチ.*片付けてください$/);
  fs.writeFileSync(path.join(t.folder, "a.txt"), "ほか\n");
  assert.match((await t.clean(making)).note ?? "", /もとからあるブランチ.*足りないファイルがあるかもしれません/);
  fs.writeFileSync(path.join(t.folder, "a.txt"), "a\n");
  // ブランチは消さないので、ほかの予約が元に選んでいるかは見ない
  t.broken.bases = true;
  assert.deepEqual([await t.clean(making), fs.existsSync(t.folder)], [CLEAN, false]);
  assert.notEqual(t.branches(), "");
  // ワークツリーがもうなければ、済んでいる
  assert.deepEqual([await t.clean(making), t.branches() !== ""], [CLEAN, true]);
});

test("消しかけの印があっても、欠けたファイルと Kickoff が書くもののほかに手が入っていれば残し、画面から片付けられるように印を外す", async () => {
  const t = await crashed({ "a.txt": "a\n", "b.txt": "b\n", ".gitignore": "node_modules/\n" }, { carry: false });
  const lock = () => t.git("worktree", "lock", "--reason", "kickoff-removing", t.folder);
  const kept = async () => {
    assert.match((await t.clean()).note ?? "", /消さずに残しました.*足りないファイルがあるかもしれません/);
    assert.doesNotMatch(t.git("worktree", "list", "--porcelain"), /locked/);
  };
  lock();
  fs.rmSync(path.join(t.folder, "b.txt"));
  fs.writeFileSync(path.join(t.folder, "a.txt"), "直した\n");
  await kept();
  // 「.git」から消えたあとに、同じ場所へ自分のフォルダを作った
  lock();
  fs.rmSync(t.folder, { recursive: true });
  fs.mkdirSync(t.folder);
  fs.writeFileSync(path.join(t.folder, "mine.txt"), "自分の\n");
  await kept();
  assert.ok(fs.existsSync(path.join(t.folder, "mine.txt")));
  // 消しかけのまま: .gitignore が先に消えていても、写した node_modules は手が入ったうちに数えない
  lock();
  fs.rmSync(path.join(t.folder, "mine.txt"));
  fs.mkdirSync(path.join(t.folder, "node_modules"));
  fs.writeFileSync(path.join(t.folder, "node_modules", "half.js"), "");
  assert.deepEqual([await t.clean(), t.branches(), fs.existsSync(t.folder)], [CLEAN, "", false]);
});

test("取り出している途中の印があっても、「.git」のないフォルダに中身があれば、Kickoff が作ったものではないので残す", async () => {
  const t = await crashed({ "a.txt": "a\n" }, { stopAt: () => true });
  t.git("worktree", "add", "-q", "-b", BRANCH, t.folder);
  fs.writeFileSync(path.join(gitIn(t.folder)("rev-parse", "--absolute-git-dir").trim(), "locked"), "initializing");
  fs.rmSync(path.join(t.folder, ".git"));
  assert.match((await t.clean()).note ?? "", /消さずに残しました/);
  assert.ok(fs.existsSync(path.join(t.folder, "a.txt")));
});

test("元の場所へ戻せない変更があれば、退避もワークツリーも残し、両方を知らせる", async () => {
  const t = await crashed({ "a.txt": "a\n" }, { change: (repo) => fs.writeFileSync(path.join(repo, "a.txt"), "mine\n") });
  fs.writeFileSync(path.join(t.repo, "a.txt"), "ほかのチャットの変更\n");
  const { note, done } = await t.clean();
  assert.equal(done, true);
  assert.match(note ?? "", /退避「kickoff-carry-[^」]+」に残してあります[\s\S]*ワークツリー（feat\/x）も残しました/);
  assert.equal(t.read("a.txt"), "ほかのチャットの変更\n");
  assert.ok(fs.existsSync(t.folder));
});

test("消せなかったら済んだことにせず、情報を残す。途中まで消えていても、もう一度片付ければ続きから消せる", async () => {
  const t = await crashed({ "a.txt": "a\n" }, { carry: false });
  // 利用者がロックしたワークツリーは消せない
  t.git("worktree", "lock", "--reason", "使う", t.folder);
  assert.deepEqual(await t.clean(), { note: "移すために作ったワークツリー（feat/x）を消せませんでした", done: false });
  t.git("worktree", "unlock", t.folder);
  // 消している途中で切れたところ
  t.git("worktree", "lock", "--reason", "kickoff-removing", t.folder);
  fs.rmSync(path.join(t.folder, "a.txt"));
  assert.deepEqual([await t.clean(), t.branches(), fs.existsSync(t.folder)], [CLEAN, "", false]);
});

test("ワークツリーの一覧にないフォルダが残っていたら、消さずに場所を知らせる（空なら消す）", async () => {
  const t = await crashed({ "a.txt": "a\n" }, { stopAt: () => true });
  fs.mkdirSync(t.folder, { recursive: true });
  assert.deepEqual([await t.clean(), fs.existsSync(t.folder)], [CLEAN, false]);
  fs.mkdirSync(t.folder);
  fs.writeFileSync(path.join(t.folder, "a.txt"), "a\n");
  const { note, done } = await t.clean();
  assert.deepEqual([done, note?.includes(t.folder), fs.existsSync(t.folder)], [true, true, true]);
  // リポジトリの中のフォルダを本体にしたプロジェクトでは、作業するフォルダはワークツリーの中。残骸は一番上で見る
  const app = path.join(t.repo, "app");
  fs.mkdirSync(app);
  const inner = await t.clean({ folder: path.join(t.folder, "app") }, app);
  assert.ok(inner.note?.includes(`${t.folder}（`), inner.note ?? "");
});

test("片付けずに外すときは、ワークツリーと変更の場所を伝え、あとで利用者が消せるように印を外す", async () => {
  const t = await crashed({ "a.txt": "a\n" }, { change: (repo) => fs.writeFileSync(path.join(repo, "a.txt"), "mine\n") });
  t.git("worktree", "lock", "--reason", "kickoff-removing", t.folder);
  const text = await leaveWork(t.repo, t.work);
  assert.ok(text.includes(t.folder) && text.includes(t.work.carry!.tag), text);
  assert.doesNotMatch(t.git("worktree", "list", "--porcelain"), /locked/);
});

/** 変更を持っていき、post-checkout のフックが無視するフォルダを作ったワークツリーで、消すのに 1 回失敗したところ */
async function failedOnce() {
  const t = await crashed(
    { "a.txt": "a\n", ".gitignore": "dist/\n" },
    {
      change: (repo) => {
        fs.mkdirSync(path.join(repo, ".git", "hooks"), { recursive: true });
        fs.writeFileSync(path.join(repo, ".git", "hooks", "post-checkout"), "#!/bin/sh\nmkdir -p dist\necho x > dist/out.js\n", { mode: 0o755 });
        fs.writeFileSync(path.join(repo, "a.txt"), "mine\n");
        fs.writeFileSync(path.join(repo, "new.txt"), "new\n");
      },
    },
  );
  const pass = failingGit("*worktree\\ remove*");
  assert.deepEqual([(await t.clean()).done, t.read("a.txt"), t.read("new.txt")], [false, "mine\n", "new\n"]);
  pass();
  return t;
}

test("変更を持っていったワークツリーを消すのに失敗しても、Kickoff が入れた変更とフックの作ったものは手が入ったうちに数えず、続きから消す", async () => {
  const t = await failedOnce();
  // 途中まで消えている（.gitignore が先に消えると、無視していたものが新しいファイルに見える）
  for (const name of ["a.txt", ".gitignore"]) fs.rmSync(path.join(t.folder, name));
  assert.deepEqual([await t.clean(), t.branches(), fs.existsSync(t.folder)], [CLEAN, "", false]);
});

test.each([
  ["持っていったファイルを直した", (folder: string) => fs.writeFileSync(path.join(folder, "new.txt"), "直した\n")],
  ["無視するフォルダに足した", (folder: string) => fs.writeFileSync(path.join(folder, "dist", "mine.js"), "自分の\n")],
  ["ステージした", (folder: string) => void gitIn(folder)("add", "new.txt")],
])("消すのに失敗したあとで%sなら、残す", async (_name, touch) => {
  const t = await failedOnce();
  touch(t.folder);
  assert.match((await t.clean()).note ?? "", /消さずに残しました/);
  assert.ok(fs.existsSync(path.join(t.folder, "new.txt")));
});

test("取り出している途中で切れたところへ置いたファイルと、直したファイルがあれば残し、画面から片付けられるように印を外す", async () => {
  const t = await crashed({ "a.txt": "a\n", "b.txt": "b\n" }, { stopAt: () => true });
  t.git("worktree", "add", "-q", "-b", BRANCH, t.folder);
  const index = path.join(path.dirname(t.lockFile()), "index");
  const [mine, a, b] = ["mine.txt", "a.txt", "b.txt"].map((name) => path.join(t.folder, name));
  // 索引は、取り出し終えるまでできない
  fs.rmSync(index);
  fs.rmSync(b);
  for (const how of ["branched", "checked_out"] as const) {
    for (const [file, text] of [[mine, "自分の\n"], [a, "直した\n"]] as const) {
      fs.writeFileSync(t.lockFile(), "initializing");
      fs.writeFileSync(file, text);
      const { note, done } = await t.clean({ how });
      assert.deepEqual([done, /消さずに残しました.*足りないファイル/.test(note ?? "") || /残しました.*足りないファイル/.test(note ?? ""), fs.existsSync(file)], [true, true, true], note ?? "");
      assert.doesNotMatch(t.git("worktree", "list", "--porcelain"), /locked/);
      if (file === mine) fs.rmSync(file);
      else fs.writeFileSync(file, "a\n");
    }
  }
  fs.writeFileSync(t.lockFile(), "initializing");
  assert.deepEqual([await t.clean(), t.branches(), fs.existsSync(t.folder)], [CLEAN, "", false]);
});

test("取り出しの途中のものを消している間に切れて、「.git」が先に消えていても、続きから消す", async () => {
  const t = await crashed({ "a.txt": "a\n", "b.txt": "b\n" }, { stopAt: () => true });
  t.git("worktree", "add", "-q", "-b", BRANCH, t.folder);
  fs.writeFileSync(t.lockFile(), "initializing");
  const pass = failingGit("*worktree\\ remove*");
  assert.equal((await t.clean()).done, false);
  pass();
  for (const name of [".git", "a.txt"]) fs.rmSync(path.join(t.folder, name));
  assert.deepEqual([await t.clean(), t.branches(), fs.existsSync(t.folder)], [CLEAN, "", false]);
});

test("中を調べられなければ、手が入ったとも片付いたとも決めず、理由を添えて、あとでもう一度片付ける", async () => {
  const t = await crashed({ "a.txt": "a\n" }, { carry: false });
  const failed = /ワークツリー（feat\/x）を消せませんでした/;
  for (const change of [{}, { ready: false, mark: null }]) {
    const pass = failingGit("*status*");
    const { note, done } = await t.clean(change);
    assert.deepEqual([done, failed.test(note ?? "")], [false, true], note ?? "");
    pass();
  }
  t.broken.bases = true;
  const { note, done } = await t.clean();
  assert.deepEqual([done, failed.test(note ?? ""), note?.includes("読めません")], [false, true, true], note ?? "");
  t.broken.bases = false;
  assert.deepEqual(await t.clean(), CLEAN);
});

test("やり直すとき、同じ名前の作りかけに手が入っていれば、場所を伝えて止まる。別の名前なら残して進み、用意の済んだもうあるブランチはそのまま使う", async () => {
  const t = await crashed({ "a.txt": "a\n", "b.txt": "b\n" }, { carry: false });
  const half = { how: "checked_out", ready: false, mark: null } as const;
  assert.deepEqual(await t.retry(BRANCH, { how: "checked_out" }), CLEAN);
  fs.writeFileSync(path.join(t.folder, "a.txt"), "直した\n");
  for (const change of [half, {}]) {
    const stuck = await t.retry(BRANCH, change);
    assert.deepEqual([stuck.done, stuck.fix, stuck.note?.includes(t.folder), /別の名前/.test(stuck.note ?? "")], [false, "name", true, true], stuck.note ?? "");
    const other = await t.retry("feat/y", change);
    assert.deepEqual([other.done, /残しました/.test(other.note ?? "")], [true, true]);
  }
  fs.writeFileSync(path.join(t.folder, "a.txt"), "a\n");
  assert.deepEqual([await t.retry(BRANCH, half), fs.existsSync(t.folder)], [CLEAN, false]);
});
