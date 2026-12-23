import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import { addSubmodule, gitIn, gitRepo } from "@/foundation/core/testing/gitRepo";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { failingGit } from "@/foundation/core/testing/failingGit";
import { stashForCarry } from "./carryStash";
import { applyCarryTo, carryOutcomeOf, hashFiles, openCarryFiles } from "./carryApply";

const BASE = { "text.txt": "1\n2\n3\n", "other.txt": "o\n", "bin.dat": "\0a", "gone.txt": "g\n" };

/** 元（main）の変更 mine を退避に入れ、theirs のコミットのあるブランチのワークツリー wt を作る。sub = プロジェクトのフォルダ */
async function carriedTo(theirs: (write: Write, git: Git) => void, mine: (write: Write, git: Git) => void, { files = BASE as Record<string, string>, sub = "" } = {}) {
  const root = tempDir({ real: true });
  const { dir, git } = gitRepo({ dir: path.join(root, "app"), files });
  const wt = path.join(root, "wt");
  git("worktree", "add", "-q", "-b", "theirs", wt);
  theirs(writer(wt), gitIn(wt));
  gitIn(wt)("add", "-A");
  gitIn(wt)("commit", "-q", "--allow-empty", "-m", "theirs");
  mine(writer(dir), git);
  const carried = await stashForCarry(path.join(dir, sub));
  assert.ok(carried);
  return { dir, git, wt, inWt: gitIn(wt), carried, read: (name: string) => fs.readFileSync(path.join(wt, name), "utf8"), apply: () => applyCarryTo(path.join(wt, sub), carried) };
}
type Git = ReturnType<typeof gitIn>;
type Write = ReturnType<typeof writer>;
const writer = (dir: string) => (name: string, text: string) => {
  fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
  fs.writeFileSync(path.join(dir, name), text);
};

test("ぶつからなければ、違う元でもステージの状態ごと入る", async () => {
  const t = await carriedTo((w) => w("other.txt", "theirs\n"), (w, git) => {
    w("text.txt", "1\n2\nmine\n");
    git("add", "text.txt");
    w("new.txt", "new\n");
  });
  assert.deepEqual(await t.apply(), { kind: "clean" });
  assert.equal(t.inWt("status", "--porcelain"), "M  text.txt\n?? new.txt\n");
});

test("文字の同じ行・バイナリは未解決として挙げ、ほかの変更は入れる", async () => {
  const t = await carriedTo(
    (w) => {
      w("text.txt", "1\ntheirs\n3\n");
      w("bin.dat", "\0theirs");
    },
    (w) => {
      w("text.txt", "1\nmine\n3\n");
      w("bin.dat", "\0mine");
      w("other.txt", "mine\n");
    },
  );
  assert.deepEqual(await t.apply(), { kind: "conflict", unresolved: ["bin.dat", "text.txt"], blocked: [], unstaged: true });
  assert.match(t.read("text.txt"), /<<<<<<<[\s\S]*theirs[\s\S]*=======[\s\S]*mine[\s\S]*>>>>>>>/);
  assert.equal(t.read("other.txt"), "mine\n");
});

test("片方で消したファイルも未解決として挙げる", async () => {
  const t = await carriedTo((w) => w("gone.txt", "theirs\n"), (_w, git) => void git("rm", "-q", "gone.txt"));
  const outcome = await t.apply();
  assert.deepEqual(outcome.kind === "conflict" && outcome.unresolved, ["gone.txt"]);
});

test("ステージした変更がぶつかると何も入らないので、ステージなしで入れ直す（stash.index・rerere を設定していても）", async () => {
  const t = await carriedTo((w) => w("text.txt", "1\ntheirs\n3\n"), (w, git) => {
    w("text.txt", "1\nmine\n3\n");
    git("add", "text.txt");
    w("new.txt", "new\n");
  });
  // 同じぶつかりを前に直した覚えを作る（当てると、直って見えるのに失敗と返る）
  t.git("config", "rerere.enabled", "true");
  t.git("config", "rerere.autoupdate", "true");
  assert.throws(() => t.inWt("stash", "apply", t.carried.sha));
  writer(t.wt)("text.txt", "1\nboth\n3\n");
  t.inWt("add", "text.txt");
  t.inWt("rerere");
  t.inWt("reset", "-q", "--hard");
  t.inWt("clean", "-fdq");
  t.git("config", "stash.index", "true");
  assert.deepEqual(await t.apply(), { kind: "conflict", unresolved: ["text.txt"], blocked: [], unstaged: true });
  assert.equal(t.read("new.txt"), "new\n");
});

test("git add 済みの新しいファイルが、移した先の同じ名前のファイルとぶつかったら、未解決として挙げる", async () => {
  const t = await carriedTo((w) => w("new.txt", "theirs\n"), (w, git) => {
    w("new.txt", "mine\n");
    git("add", "new.txt");
    w("other.txt", "mine\n");
  });
  assert.deepEqual(await t.apply(), { kind: "conflict", unresolved: ["new.txt"], blocked: [], unstaged: true });
  assert.match(t.read("new.txt"), /<<<<<<<[\s\S]*theirs[\s\S]*=======[\s\S]*mine[\s\S]*>>>>>>>/);
  assert.equal(t.read("other.txt"), "mine\n");
});

test("入れ直してぶつからなければ、ステージが外れたことだけを返す", async () => {
  // ステージしたときの中身はぶつかるが、そのあと書き換えた中身は移した先と同じ
  const t = await carriedTo((w) => w("text.txt", "1\ntheirs\n3\n"), (w, git) => {
    w("text.txt", "1\nstaged\n3\n");
    git("add", "text.txt");
    w("text.txt", "1\ntheirs\n3\n");
    w("other.txt", "mine\n");
  });
  assert.deepEqual(await t.apply(), { kind: "unstaged" });
  assert.equal(t.inWt("status", "--porcelain"), " M other.txt\n");
});

test("git add したあとに消した新しいファイルは、移した先でも消えたまま。移した先にもともとある同じ中身のファイルは消さない", async () => {
  const mine = (w: Write, git: Git) => {
    w("add.txt", "add\n");
    git("add", "add.txt");
    w("other.txt", "mine\n");
  };
  const removed = (dir: string) => fs.rmSync(path.join(dir, "add.txt"));
  const t = await carriedTo(() => {}, (w, git) => (mine(w, git), removed(git("rev-parse", "--show-toplevel").trim())));
  assert.deepEqual(await t.apply(), { kind: "clean" });
  assert.equal(t.inWt("status", "--porcelain"), "AD add.txt\n M other.txt\n");
  const there = await carriedTo((w) => w("add.txt", "add\n"), (w, git) => (mine(w, git), removed(git("rev-parse", "--show-toplevel").trim())));
  await there.apply();
  assert.equal(there.read("add.txt"), "add\n");
  assert.equal(there.read("other.txt"), "mine\n");
});

test("移した先に別の中身がある新しいファイルは「入らなかった」として挙げ、ほかの変更とステージの状態は保つ。同じ中身ならぶつかりにしない", async () => {
  const mine = (w: Write, git: Git) => {
    w("text.txt", "1\n2\nmine\n");
    git("add", "text.txt");
    w("new.txt", "mine\n");
    w("same.txt", "same\n");
  };
  const t = await carriedTo((w) => (w("new.txt", "theirs\n"), w("same.txt", "same\n")), mine);
  assert.deepEqual(await t.apply(), { kind: "conflict", unresolved: [], blocked: ["new.txt"], unstaged: false });
  assert.equal(t.read("new.txt"), "theirs\n");
  assert.equal(t.inWt("diff", "--cached", "--name-only"), "text.txt\n");
  // 移した先でも変わったファイルは、合わさって入る（中身が退避と違っても、入っている）
  const long = { "long.txt": "1\n2\n3\n4\n5\n6\n7\n8\n9\n" };
  const same = await carriedTo((w) => (w("new.txt", "mine\n"), w("long.txt", long["long.txt"].replace("1", "theirs"))), (w) => (w("new.txt", "mine\n"), w("long.txt", long["long.txt"].replace("9", "mine"))), { files: long });
  assert.deepEqual(await same.apply(), { kind: "clean" });
  assert.equal(same.read("long.txt"), "theirs\n2\n3\n4\n5\n6\n7\n8\nmine\n");
});

test("同じ変更がもう入っているファイル・移した先で名前の変わったファイルを、入らなかったと取り違えない", async () => {
  const long = "1\n2\n3\n4\n5\n6\n7\n8\n9\n";
  const t = await carriedTo(
    (w, git) => {
      w("same.txt", long.replace("1", "theirs").replace("9", "mine"));
      git("mv", "old.txt", "moved.txt");
      w("new.txt", "theirs\n");
    },
    (w) => {
      w("same.txt", long.replace("9", "mine"));
      w("old.txt", long.replace("5", "mine"));
      w("new.txt", "mine\n");
    },
    { files: { "same.txt": long, "old.txt": long.replace("1", "old") } },
  );
  assert.deepEqual(await t.apply(), { kind: "conflict", unresolved: [], blocked: ["new.txt"], unstaged: false });
  assert.match(t.read("moved.txt"), /4\nmine\n6/);
});

test("サブモジュールに変更があっても、ほかの変更は入る", async () => {
  const root = tempDir({ real: true });
  const { dir, git } = gitRepo({ dir: path.join(root, "app"), files: BASE });
  const sub = addSubmodule(dir, "sub");
  const wt = path.join(root, "wt");
  git("worktree", "add", "-q", "-b", "theirs", wt);
  writer(wt)("new.txt", "theirs\n");
  writer(sub.dir)("in.txt", "changed\n");
  sub.git("commit", "-q", "-am", "sub");
  git("add", "sub");
  writer(dir)("text.txt", "1\n2\nmine\n");
  writer(dir)("new.txt", "mine\n");
  const carried = await stashForCarry(dir);
  assert.ok(carried);
  assert.deepEqual(await applyCarryTo(wt, carried), { kind: "conflict", unresolved: [], blocked: ["new.txt"], unstaged: false });
  assert.equal(fs.readFileSync(path.join(wt, "text.txt"), "utf8"), "1\n2\nmine\n");
  assert.equal(fs.readFileSync(path.join(sub.dir, "in.txt"), "utf8"), "changed\n");
});

test("新しいファイルの名前が移した先のフォルダと重なったとき、巻き添えで入らなかった新しいファイルも挙げる", async () => {
  const t = await carriedTo((w) => w("name/in.txt", "theirs\n"), (w) => (w("name", "mine\n"), w("z.txt", "z\n")));
  const outcome = await t.apply();
  assert.ok(outcome.kind === "conflict" && outcome.blocked.includes("name"));
  const absent = fs.existsSync(path.join(t.wt, "z.txt")) ? [] : ["z.txt"];
  assert.deepEqual(outcome.blocked, ["name", ...absent]);
});

test("プロジェクトがリポジトリの中のフォルダでも、パスは一番上から", async () => {
  const t = await carriedTo((w) => (w("app/a.txt", "theirs\n"), w("app/new.txt", "theirs\n")), (w) => (w("app/a.txt", "mine\n"), w("app/new.txt", "mine\n")), { files: { "app/a.txt": "a\n", "out.txt": "o\n" }, sub: "app" });
  assert.deepEqual(await t.apply(), { kind: "conflict", unresolved: ["app/a.txt"], blocked: ["app/new.txt"], unstaged: true });
});

test("ぶつかったのではなく、変更が入らないまま失敗したら、入ったことにせず投げる", async () => {
  const t = await carriedTo((w) => w("other.txt", "theirs\n"), (w) => w("text.txt", "1\n2\nmine\n"));
  failingGit("*stash*apply*");
  await assert.rejects(t.apply(), /テストで失敗させた/);
  assert.equal(t.read("text.txt"), BASE["text.txt"]);
});

test("ぶつかりも阻まれたファイルもないのに、入っていない変更があれば、ほかの失敗とする", () => {
  const none = { unresolved: [], missing: [], blocked: [], lostStage: false };
  assert.equal(carryOutcomeOf({ ...none, missing: ["a"] }), null);
  assert.equal(carryOutcomeOf({ ...none, missing: ["a"], blocked: ["b"] }), null);
  assert.deepEqual(carryOutcomeOf({ ...none, lostStage: true }), { kind: "unstaged" });
});

test("直ったか: 未解決の印が消え、中身も入れた直後と違えば直っている。印だけ・中身だけではまだ", async () => {
  const t = await carriedTo((w) => (w("text.txt", "1\ntheirs\n3\n"), w("new.txt", "theirs\n")), (w) => (w("text.txt", "1\nmine\n3\n"), w("new.txt", "mine\n")));
  await t.apply();
  const carry = { unresolved: await hashFiles(t.wt, ["text.txt"]), blocked: await hashFiles(t.wt, ["new.txt"]) };
  assert.deepEqual(await openCarryFiles(t.wt, carry), { unresolved: ["text.txt"], blocked: ["new.txt"] });
  t.inWt("add", "text.txt");
  assert.deepEqual((await openCarryFiles(t.wt, carry)).unresolved, ["text.txt"], "印の消えた中身のまま");
  t.inWt("reset", "-q", "text.txt");
  // 中身だけ直して、まだ git add していない
  const fresh = await carriedTo((w) => w("text.txt", "1\ntheirs\n3\n"), (w) => w("text.txt", "1\nmine\n3\n"));
  await fresh.apply();
  const marked = { unresolved: await hashFiles(fresh.wt, ["text.txt"]), blocked: [] };
  writer(fresh.wt)("text.txt", "1\nboth\n3\n");
  assert.deepEqual((await openCarryFiles(fresh.wt, marked)).unresolved, ["text.txt"], "未解決の印が残っている");
  writer(t.wt)("text.txt", "1\nboth\n3\n");
  fs.rmSync(path.join(t.wt, "new.txt"));
  assert.deepEqual(await openCarryFiles(t.wt, carry), { unresolved: [], blocked: [] });
});
