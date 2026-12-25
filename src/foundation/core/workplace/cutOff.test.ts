// 作りかけ・消しかけのワークツリーに、ほかの誰かの手が入ったかの判断（本物の Git）。
// 誤って「入っていない」と答えると利用者のファイルを消し、誤って「入った」と答えると同じ名前でやり直せない。形を足すときは、この一覧に 1 行足す
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import { gitIn, gitRepo } from "@/foundation/core/testing/gitRepo";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { until } from "@/foundation/core/testing/until";
import { cutOffWorktree, markRemoving, noteAdded, releaseCutOff, REMOVING as REMOVING_LOCK, touchedByOthers, unfinishedProblem } from "./cutOff";

/** 作るときに Kickoff が書くもの（worktrees の writes と同じ形） */
const own = (file: string) => /(^|\/)node_modules\/?$/.test(file) || /^\.env(\..+)?$/.test(path.basename(file));

const FILES = { "a.txt": "aaaa\nbbbb\n", "b.txt": "b\n", ".env.development": "A=1\n", ".gitignore": "node_modules\n.env\n*.log\ndist/\n" };

/** 取り出したばかりのワークツリー（adding = 取り出しの途中で Git が強制終了した形にする: 作っている途中の印と、書き終えていない索引のロックがあり、索引がまだない） */
function made({ adding = false, hook }: { adding?: boolean; hook?: string } = {}) {
  const { dir: repo, git } = gitRepo({ dir: path.join(tempDir({ real: true }), "app"), files: FILES });
  if (hook !== undefined) {
    fs.mkdirSync(path.join(repo, ".git", "hooks"), { recursive: true });
    fs.writeFileSync(path.join(repo, ".git", "hooks", "post-checkout"), `#!/bin/sh\n${hook}\n`, { mode: 0o755 });
  }
  const root = path.join(path.dirname(repo), "w");
  git("worktree", "add", "-q", "-b", "x", root);
  const admin = path.join(repo, ".git", "worktrees", "w");
  if (adding) {
    fs.writeFileSync(path.join(admin, "locked"), "initializing");
    fs.rmSync(path.join(admin, "index"));
    fs.writeFileSync(path.join(admin, "index.lock"), "");
  }
  const sha = git("rev-parse", "HEAD").trim();
  return {
    repo,
    root,
    admin,
    git,
    at: (name: string) => path.join(root, name),
    put: (name: string, text: string) => {
      fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
      fs.writeFileSync(path.join(root, name), text);
    },
    touched: async () => touchedByOthers(repo, root, { sha, cut: await cutOffWorktree(repo, root), own }),
  };
}
type Made = ReturnType<typeof made>;

/** 途中の形ごとの、手を入れる前の用意 */
const STAGES = {
  用意の途中: async () => made(),
  取り出しの途中: async () => made({ adding: true }),
  消しかけ: async () => {
    const t = made();
    assert.equal(await markRemoving(t.repo, t.root, { halfMade: false, own }), true);
    return t;
  },
  消しかけを残したあと: async (): Promise<Made> => {
    const t = await STAGES.消しかけ();
    await releaseCutOff(t.repo, t.root, { adding: false });
    return t;
  },
  取り出しの途中を残したあと: async () => {
    const t = made({ adding: true });
    await releaseCutOff(t.repo, t.root, { adding: true });
    return t;
  },
};
type Stage = keyof typeof STAGES;
const ALL = Object.keys(STAGES) as Stage[];
const REMOVING: Stage[] = ["消しかけ", "消しかけを残したあと"];
const ADDING: Stage[] = ["取り出しの途中", "取り出しの途中を残したあと"];

type Shape = [name: string, touch: (t: Made) => void, stages?: Stage[]];

const KEEP: Shape[] = [
  ["Git で管理しているファイルを直した", (t) => t.put("a.txt", "直した\n")],
  ["Git で管理している .env を直した", (t) => t.put(".env.development", "A=2\n")],
  ["無視している .env を置いた", (t) => t.put(".env", "MINE=1\n"), ADDING],
  ["node_modules を入れた", (t) => t.put("node_modules/p/index.js", "1"), ADDING],
  ["無視していない .env を置いた", (t) => t.put(".env.local", "MINE=1\n")],
  ["新しいファイルを置いた", (t) => t.put("mine.txt", "自分の\n")],
  ["無視しているファイルを置いた", (t) => t.put("mine.log", "自分の\n")],
  ["無視しているフォルダの中に置いた", (t) => t.put("dist/mine.js", "自分の\n")],
  ["途中までに見えて、コミットの中身と違う", (t) => t.put("a.txt", "aaX")],
  ["ファイルを消した", (t) => fs.rmSync(t.at("b.txt")), ["用意の途中"]],
  [
    "ステージした",
    (t) => {
      t.put("a.txt", "直した\n");
      gitIn(t.root)("add", "a.txt");
    },
    ["用意の途中", ...REMOVING],
  ],
];

const DROP: Shape[] = [
  ["何もしていない", () => {}],
  [
    "Kickoff が node_modules と .env を写した",
    (t) => {
      t.put("node_modules/p/index.js", "1");
      t.put(".env", "P=1\n");
    },
    ["用意の途中"],
  ],
  ["中のフォルダにも node_modules を写した", (t) => t.put("packages/p/node_modules/q/index.js", "1"), ["用意の途中"]],
  ["写した node_modules がリンク", (t) => fs.symlinkSync(t.repo, t.at("node_modules")), ["用意の途中"]],
  ["ファイルが欠けている", (t) => fs.rmSync(t.at("b.txt")), [...ADDING, ...REMOVING]],
  ["書いている途中のファイルがある", (t) => t.put("a.txt", "aaaa\nb"), ADDING],
  ["空のファイルで止まっている", (t) => t.put("a.txt", ""), ADDING],
  [
    ".gitignore が先に消え、写したものが新しいファイルに見える",
    (t) => {
      fs.rmSync(t.at(".gitignore"));
      t.put("node_modules/p/index.js", "1");
    },
    REMOVING,
  ],
  [
    "退避を画面に出す設定で、退避がある",
    (t) => {
      t.git("config", "status.showStash", "true");
      fs.writeFileSync(path.join(t.repo, "s.txt"), "s");
      t.git("stash", "push", "-q", "-u");
    },
  ],
];

const rows = (shapes: Shape[]) => shapes.flatMap(([name, touch, stages = ALL]) => stages.map((stage) => [stage, name, touch] as const));

test.each(rows(KEEP))("残す（%s）: %s", async (stage, _name, touch) => {
  const t = await STAGES[stage]();
  touch(t);
  assert.equal(await t.touched(), true);
});

test.each(rows(DROP))("消してよい（%s）: %s", async (stage, _name, touch) => {
  const t = await STAGES[stage]();
  touch(t);
  assert.equal(await t.touched(), false);
});

test("取り出しのフックが作ったものは、直後の控えと同じ間だけ、手が入ったうちに数えない", async () => {
  const t = made({ hook: "mkdir -p dist gen; echo 1 > dist/out.js; echo 1 > gen/new.txt" });
  assert.equal(await t.touched(), true);
  await noteAdded(t.repo, t.root, own);
  t.put(".env", "P=1\n");
  assert.equal(await t.touched(), false);
  // 大きさが同じ書き換えも、更新時刻で分かる
  t.put("gen/new.txt", "2\n");
  assert.equal(await t.touched(), true);
});

test("いまの様子を控え直せなかったら、前の控えも残さない（古い控えと比べて、手が入ったかを誤らない）", async () => {
  const t = made({ hook: "mkdir -p dist; echo 1 > dist/out.js" });
  await noteAdded(t.repo, t.root, own);
  assert.equal(await t.touched(), false);
  const index = path.join(t.admin, "index");
  const saved = fs.readFileSync(index);
  fs.writeFileSync(index, "壊れた");
  await noteAdded(t.repo, t.root, own);
  fs.writeFileSync(index, saved);
  assert.equal(await t.touched(), true);
});

test("消し始める前からあった .env（無視していないもの・写したもの）も、そのあとで直せば残す", async () => {
  for (const name of [".env.local", ".env"]) {
    const t = made();
    t.put(name, "P=1\n");
    assert.equal(await markRemoving(t.repo, t.root, { halfMade: false, own }), true);
    assert.equal(await t.touched(), false, name);
    t.put(name, "P=1\nMINE=1\n");
    assert.equal(await t.touched(), true, name);
  }
});

test("消し始めの控えを書いたところで切れ、印がまだ付いていなければ、その控えとは比べない（控えの中にあるだけの、利用者のファイルを消さない）", async () => {
  const t = made();
  t.put("mine.txt", "自分の\n");
  await markRemoving(t.repo, t.root, { halfMade: false, own });
  t.git("worktree", "unlock", t.root);
  assert.equal(await t.touched(), true);

  const half = made({ adding: true });
  half.put("mine.txt", "自分の\n");
  await markRemoving(half.repo, half.root, { halfMade: true, own });
  fs.writeFileSync(path.join(half.admin, "locked"), "initializing");
  assert.equal(await half.touched(), true);
});

test("サブモジュールの変更を見ない設定でも、中を直していれば残す", async () => {
  const t = made();
  const { dir: lib } = gitRepo({ files: { "lib.txt": "l\n" } });
  const git = gitIn(t.root);
  git("-c", "protocol.file.allow=always", "submodule", "add", "-q", lib, "lib");
  git("config", "-f", ".gitmodules", "submodule.lib.ignore", "all");
  git("add", ".");
  git("commit", "-qm", "sub");
  const touched = () => touchedByOthers(t.repo, t.root, { sha: null, cut: null, own });
  assert.equal(await touched(), false);
  t.put("lib/lib.txt", "直した\n");
  assert.equal(await touched(), true);
});

test("途中で止まったものを残したら、欠けたファイルが戻るまで、使い始めない理由と場所を返す。戻せば、そのあとで消したファイルは見ない", async () => {
  for (const stage of ["消しかけを残したあと", "取り出しの途中を残したあと"] as const) {
    const t = await STAGES[stage]();
    const problem = () => unfinishedProblem(t.repo, { root: t.root, branch: "x" });
    fs.rmSync(t.at("b.txt"));
    // 残すときに索引を作るので、使い始めるかを見る前でも、Git や変更の画面からそのまま戻せる
    gitIn(t.root)("restore", "b.txt");
    fs.rmSync(t.at("b.txt"));
    const text = (await problem()) ?? "";
    assert.deepEqual([text.includes(t.root), /「x」.*足りないファイルがあります（b\.txt）.*戻すか、片付けて.*ステージ/.test(text)], [true, true], `${stage} ${text}`);
    gitIn(t.root)("restore", "b.txt");
    assert.equal(await problem(), null, stage);
    fs.rmSync(t.at("b.txt"));
    assert.deepEqual([await problem(), await cutOffWorktree(t.repo, t.root)], [null, null], stage);
  }
});

test("取り出している本物の Git: 動いている間は索引のロックを外さず、強制終了したあとは外して、欠けたファイルを戻せるようにする", async () => {
  const { dir: repo, git } = gitRepo({ dir: path.join(tempDir({ real: true }), "app"), files: { ...FILES, ".gitattributes": "z.txt filter=wait\n", "z.txt": "z\n" } });
  // z.txt を書くところで待たせる
  const waiting = path.join(repo, ".git", "waiting");
  git("config", "filter.wait.smudge", `touch "${waiting}"; sleep 60; cat`);
  const root = path.join(path.dirname(repo), "w");
  const adding = spawn("git", ["worktree", "add", "-q", "-b", "x", root], { cwd: repo, detached: true, stdio: "ignore" });
  const ended = new Promise((resolve) => adding.once("exit", resolve));
  const lock = path.join(repo, ".git", "worktrees", "w", "index.lock");
  const problem = async () => (await unfinishedProblem(repo, { root, branch: "x" })) ?? "";
  try {
    await until(() => fs.existsSync(waiting), 10_000);
    assert.equal(await cutOffWorktree(repo, root), "adding");
    await releaseCutOff(repo, root, { adding: true });
    assert.match(await problem(), /途中です/);
    assert.ok(fs.existsSync(lock));
  } finally {
    process.kill(-adding.pid!, "SIGKILL");
    await ended;
  }
  git("config", "filter.wait.smudge", "cat");
  await until(async () => /足りないファイルがあります（.*z\.txt/.test(await problem()), 10_000);
  assert.ok(!fs.existsSync(lock));
  gitIn(root)("restore", ".");
  assert.deepEqual([await problem(), gitIn(root)("status", "--short")], ["", ""]);
});

test("索引のロックを開いているプロセスがあるかを調べられなければ、動いているものとして外さない", async () => {
  const t = await STAGES.取り出しの途中を残したあと();
  const lock = path.join(t.admin, "index.lock");
  fs.renameSync(path.join(t.admin, "index"), lock);
  const problem = (isOpen: () => Promise<boolean>) => unfinishedProblem(t.repo, { root: t.root, branch: "x" }, isOpen);
  assert.match((await problem(() => Promise.reject(new Error("lsof が動きません")))) ?? "", /途中です/);
  assert.ok(fs.existsSync(lock));
  assert.deepEqual([await problem(async () => false), fs.existsSync(lock)], [null, false]);
});

test("途中で止まったものを残したあとで、利用者が消すと決めて（ステージして）消したファイルは、欠けたうちに数えない", async () => {
  const t = await STAGES.消しかけを残したあと();
  gitIn(t.root)("rm", "-q", "b.txt");
  assert.equal(await unfinishedProblem(t.repo, { root: t.root, branch: "x" }), null);
});

test("比べられないほど大きいファイルが書きかけなら、足りないファイルに数える（消すかどうかでは、手が入ったものとして残す）", async () => {
  const { dir: repo, git } = gitRepo({ dir: path.join(tempDir({ real: true }), "app"), files: { "big.bin": "x".repeat(21 * 1024 * 1024) } });
  const root = path.join(path.dirname(repo), "w");
  git("worktree", "add", "-q", "-b", "x", root);
  git("worktree", "lock", "--reason", REMOVING_LOCK, root);
  await releaseCutOff(repo, root, { adding: false });
  fs.writeFileSync(path.join(root, "big.bin"), "xx");
  assert.match((await unfinishedProblem(repo, { root, branch: "x" })) ?? "", /足りないファイルがあります（big\.bin）/);
  assert.equal(await touchedByOthers(repo, root, { sha: null, cut: "left_removing", own }), true);
});

test.each([
  ["フォルダで選ぶ", ["--cone", "in"]],
  ["パターンで選ぶ", ["--no-cone", "/in/", "/.gitignore"]],
])("一部のフォルダだけを取り出す設定（%s）なら、範囲の外のファイルを足りないと言わず、消したことにもしない。範囲の外に利用者が置いた、無視しているファイルも消さない", async (_name, scope) => {
  const { dir: repo, git } = gitRepo({ dir: path.join(tempDir({ real: true }), "app"), files: { "in/a.txt": "a\n", "out/b.txt": "b\n", ".gitignore": ".env\n" } });
  git("sparse-checkout", "set", ...scope);
  const root = path.join(path.dirname(repo), "w");
  git("worktree", "add", "-q", "-b", "x", root);
  assert.ok(!fs.existsSync(path.join(root, "out")));
  const admin = path.join(repo, ".git", "worktrees", "w");
  fs.writeFileSync(path.join(admin, "locked"), "initializing");
  fs.renameSync(path.join(admin, "index"), path.join(admin, "index.lock"));
  fs.rmSync(path.join(root, "in", "a.txt"));
  const touched = () => touchedByOthers(repo, root, { sha: null, cut: "adding", own });
  assert.equal(await touched(), false);
  fs.mkdirSync(path.join(root, "out"));
  fs.writeFileSync(path.join(root, "out", ".env"), "MINE=1\n");
  assert.equal(await touched(), true);
  await releaseCutOff(repo, root, { adding: true });
  const problem = async () => (await unfinishedProblem(repo, { root, branch: "x" })) ?? "";
  assert.match(await problem(), /足りないファイルがあります（in\/a\.txt）/);
  gitIn(root)("restore", ".");
  assert.deepEqual([await problem(), gitIn(root)("status", "--short"), fs.readdirSync(path.join(root, "out"))], ["", "", [".env"]]);
  assert.deepEqual(fs.readdirSync(admin).filter((name) => name.startsWith("kickoff-empty")), []);
});

test("使い始めない理由: 作っている途中・消している途中なら返し、ふつうのワークツリーと本体は、ファイルを消していても返さない", async () => {
  for (const stage of ["取り出しの途中", "消しかけ"] as const) {
    const t = await STAGES[stage]();
    assert.match((await unfinishedProblem(t.repo, { root: t.root, branch: null })) ?? "", /途中です/);
  }
  const t = made();
  fs.rmSync(t.at("b.txt"));
  assert.deepEqual([await unfinishedProblem(t.repo, { root: t.root, branch: "x" }), await unfinishedProblem(t.repo, { root: t.repo, branch: "main" })], [null, null]);
});
