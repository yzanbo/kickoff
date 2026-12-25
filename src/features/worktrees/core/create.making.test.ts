// 作るのを途中で止める・作る前に控える（予約の移動が、作りかけを片付けられるように）
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import { cutOffWorktree, envStarted, releaseCutOff, touchedByOthers } from "@/foundation/core/workplace/cutOff";
import { listWorktrees } from "@/foundation/core/workplace/worktrees";
import { CommandError } from "@/foundation/core/system/exec";
import { gitIn, gitRepo } from "@/foundation/core/testing/gitRepo";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { until } from "@/foundation/core/testing/until";
import { addWorktree } from "./create";

function repoWithModules() {
  const root = tempDir({ real: true });
  const { dir: repo, git } = gitRepo({ dir: path.join(root, "app"), files: { ".gitignore": "node_modules/\n", "a.txt": "a\n" } });
  fs.mkdirSync(path.join(repo, "node_modules", "pkg"), { recursive: true });
  fs.writeFileSync(path.join(repo, "node_modules", "pkg", "index.js"), "1");
  return { repo, git, head: git("rev-parse", "HEAD").trim(), folderOf: (branch: string) => path.join(root, "app-worktrees", branch) };
}

test("onMaking: 新しく作る・もうあるブランチを取り出すときは、作る前に伝える。もうあるワークツリーを使うときは呼ばない", async () => {
  const { repo, git, head, folderOf } = repoWithModules();
  const plans: unknown[] = [];
  const making = { onMaking: (plan: unknown) => plans.push([plan, git("branch", "--list", "new").trim()]) };
  assert.equal((await addWorktree(repo, "new", { making })).how, "branched");
  assert.deepEqual(plans, [[{ how: "branched", sha: head }, ""]]);
  assert.equal((await addWorktree(repo, "new", { making })).how, "reused");
  assert.equal(plans.length, 1);
  git("branch", "old");
  assert.equal((await addWorktree(repo, "old", { making })).how, "checked_out");
  assert.deepEqual((plans[1] as unknown[])[0], { how: "checked_out", sha: head });
  assert.ok(fs.existsSync(folderOf("old")));
});

test("作る前に止めたら、ブランチもワークツリーも作らない", async () => {
  const { repo, git, folderOf } = repoWithModules();
  const stop = new AbortController();
  await assert.rejects(addWorktree(repo, "new", { making: { signal: stop.signal, onMaking: () => stop.abort(new Error("やめた")) } }), /やめた/);
  assert.equal(git("branch", "--list", "new").trim(), "");
  assert.ok(!fs.existsSync(folderOf("new")));
});

test("ワークツリーを取り出す間に止めたら、取り出し終えてから止める（node_modules は写さず、実行環境の用意もしない）", async () => {
  const { repo, head, folderOf } = repoWithModules();
  // 取り出したあとのフックで待たせ、その間に止める
  const waiting = path.join(repo, ".git", "waiting");
  const go = path.join(repo, ".git", "go");
  fs.mkdirSync(path.join(repo, ".git", "hooks"), { recursive: true });
  fs.writeFileSync(path.join(repo, ".git", "hooks", "post-checkout"), `#!/bin/sh\ntouch "${waiting}"\nwhile [ ! -f "${go}" ]; do sleep 0.02; done\necho 1 > made.txt\n`, { mode: 0o755 });
  const stop = new AbortController();
  let prepared = false;
  const made = addWorktree(repo, "new", { making: { signal: stop.signal }, onCreated: async () => void (prepared = true) });
  const failed = assert.rejects(made, /やめた/);
  await until(() => fs.existsSync(waiting), 10_000);
  stop.abort(new Error("やめた"));
  fs.writeFileSync(go, "");
  await failed;
  assert.equal(fs.readFileSync(path.join(folderOf("new"), "a.txt"), "utf8"), "a\n");
  assert.ok(!fs.existsSync(path.join(folderOf("new"), "node_modules")));
  assert.equal(prepared, false);
  // 止める前に控えるので、フックが作ったものは手が入ったうちに数えない
  assert.equal(await touchedByOthers(repo, folderOf("new"), { sha: head, cut: null, own: () => false }), false);
  // 一覧にはすぐ出る（片付ける側が探せる）
  assert.ok((await listWorktrees(repo)).some((w) => w.branch === "new"));
});

/** 取り出したあとのフックを置く */
function putHook(repo: string, body: string) {
  fs.mkdirSync(path.join(repo, ".git", "hooks"), { recursive: true });
  fs.writeFileSync(path.join(repo, ".git", "hooks", "post-checkout"), `#!/bin/sh\n${body}\n`, { mode: 0o755 });
}

// 128 は、git が作らずに断ったときと同じ終了コード（フックの中の git が失敗しても 128 になる）
test.each([
  ["終了コード 1", "exit 1"],
  ["終了コード 128", "exit 128"],
  ["中の git の失敗", "set -e\ngit rev-parse --verify -q nothing >/dev/null || git cat-file -p nothing"],
])("取り出しのフックがファイルを作ってから失敗したら（%s）、作れなかったと返すが、作りかけは自分のものと伝えたままで、フックが作ったものは手が入ったうちに数えない（同じ名前でやり直せる）", async (_name, fail) => {
  const { repo, head, folderOf } = repoWithModules();
  putHook(repo, `echo 1 > made.txt\n${fail}`);
  const plans: unknown[] = [];
  await assert.rejects(addWorktree(repo, "new", { making: { onMaking: (plan) => plans.push(plan) } }));
  assert.deepEqual(plans, [{ how: "branched", sha: head }]);
  const root = folderOf("new");
  const touched = () => touchedByOthers(repo, root, { sha: head, cut: null, own: () => false });
  assert.deepEqual([fs.existsSync(path.join(root, "made.txt")), await cutOffWorktree(repo, root), await touched()], [true, null, false]);
  fs.writeFileSync(path.join(root, "mine.txt"), "自分の");
  assert.equal(await touched(), true);
});

test("作る直前に、置き場所がほかのもの（ふつうのフォルダ・別のブランチのワークツリー）でふさがったら断るが、作ったブランチは自分のものと伝えたままにする（片付けられるように）", async () => {
  for (const block of [(root: string) => fs.mkdirSync(path.join(root, "x"), { recursive: true }), (root: string, git: (...args: string[]) => string) => void git("worktree", "add", "-q", "-b", "other", root)]) {
    const { repo, git, head, folderOf } = repoWithModules();
    const plans: unknown[] = [];
    const onMaking = (plan: unknown) => {
      plans.push(plan);
      if (plan) block(folderOf("new"), git);
    };
    await assert.rejects(addWorktree(repo, "new", { making: { onMaking } }), CommandError);
    assert.deepEqual([plans, git("branch", "--list", "new").trim()], [[{ how: "branched", sha: head }], "new"]);
  }
});

test("取り出している間に Git が止められたら（何も出さず、終了コードもない）、断られたことにせず、作りかけは自分のものと伝えたままにする", async () => {
  const { repo, git, head, folderOf } = repoWithModules();
  git("branch", "old");
  // 取り出しの変換の中から、取り出している git と、それを動かしている git worktree add を止める
  fs.mkdirSync(path.join(repo, ".git", "info"), { recursive: true });
  fs.writeFileSync(path.join(repo, ".git", "info", "attributes"), "a.txt filter=stop\n");
  git("config", "filter.stop.smudge", "kill -9 $(ps -o ppid= -p $PPID) $PPID");
  const plans: unknown[] = [];
  await assert.rejects(addWorktree(repo, "old", { making: { onMaking: (plan) => plans.push(plan) } }), (e: unknown) => e instanceof CommandError && e.stdout === "" && e.code === null);
  assert.deepEqual([plans, fs.existsSync(folderOf("old"))], [[{ how: "checked_out", sha: head }], true]);
});

test("作る直前に、ほかが同じ名前のブランチを作っていたら断り、何も作っていないと伝え直す", async () => {
  const { repo, git, head } = repoWithModules();
  const plans: unknown[] = [];
  const onMaking = (plan: unknown) => {
    plans.push(plan);
    if (plan) git("branch", "new");
  };
  await assert.rejects(addWorktree(repo, "new", { making: { onMaking } }), /同じ名前のブランチ「new」がもうあります/);
  assert.deepEqual(plans, [{ how: "branched", sha: head }, null]);
  assert.notEqual(git("branch", "--list", "new").trim(), "");
});

test("作る直前に、ほかが同じ場所へ同じブランチを取り出していたら断り、何も作っていないと伝え直す。相手のファイルは、作った直後からあったものと数えない", async () => {
  const { repo, git, head, folderOf } = repoWithModules();
  git("branch", "old");
  const root = folderOf("old");
  const plans: unknown[] = [];
  const onMaking = (plan: unknown) => {
    plans.push(plan);
    if (!plan) return;
    git("worktree", "add", "-q", root, "old");
    fs.writeFileSync(path.join(root, "mine.txt"), "自分の");
  };
  await assert.rejects(addWorktree(repo, "old", { making: { onMaking } }), CommandError);
  assert.deepEqual(plans, [{ how: "checked_out", sha: head }, null]);
  assert.equal(await touchedByOthers(repo, root, { sha: head, cut: null, own: () => false }), true);
});

test("置き場所に、フォルダのなくなったワークツリーの記録があれば、ブランチを作る前に断る（動かしただけなら、つなぎ直せるように記録に触らない）", async () => {
  const { repo, git, folderOf } = repoWithModules();
  const root = folderOf("new");
  for (const branch of ["other", "new"]) {
    git("worktree", "add", "-q", "-b", branch, root);
    const moved = `${root}-moved-${branch}`;
    fs.renameSync(root, moved);
    const plans: unknown[] = [];
    await assert.rejects(addWorktree(repo, "new", { making: { onMaking: (plan) => plans.push(plan) } }), new RegExp(`「${branch}」.*記録.*worktree repair`));
    assert.deepEqual([plans, git("branch", "--list", "new").trim() !== ""], [[], branch === "new"]);
    gitIn(repo)("worktree", "repair", moved);
    assert.equal(gitIn(moved)("status", "--short"), "");
    git("worktree", "remove", "--force", moved);
  }
});

test("フォルダのなくなった記録がロックされていても、使い回したことにせずに断る（Git は、ロックした記録に「フォルダがない」印を付けない）", async () => {
  const { repo, git, folderOf } = repoWithModules();
  await addWorktree(repo, "new");
  git("worktree", "lock", folderOf("new"));
  fs.renameSync(folderOf("new"), `${folderOf("new")}-moved`);
  await assert.rejects(addWorktree(repo, "new"), /記録がありますが、フォルダが見つかりません/);
  // 空いた所にふつうのフォルダができていても、Git のワークツリーではないので使わない
  fs.mkdirSync(folderOf("new"));
  await assert.rejects(addWorktree(repo, "new"), /フォルダがすでにあります/);
});

test("実行環境のファイルを書き始める前に、書き始めた印を付ける（印のない間の .env は、ほかの誰かが置いたもの）", async () => {
  const { repo, folderOf } = repoWithModules();
  const started = () => envStarted(repo, folderOf("new"));
  let before: boolean | null = null;
  const stop = new AbortController();
  const making = { signal: stop.signal };
  await addWorktree(repo, "new", { making, onCreated: async () => void (before = await started()) });
  assert.equal(before, true);
});

test("途中で止まって欠けたファイルのあるワークツリーは、使い回さずに理由を出して断る。ファイルを戻せば使える", async () => {
  const { repo, git, folderOf } = repoWithModules();
  await addWorktree(repo, "new");
  const root = folderOf("new");
  git("worktree", "lock", "--reason", "kickoff-removing", root);
  fs.rmSync(path.join(root, "a.txt"));
  await assert.rejects(addWorktree(repo, "new"), /途中です/);
  await releaseCutOff(repo, root, { adding: false });
  await assert.rejects(addWorktree(repo, "new"), /足りないファイルがあります/);
  gitIn(root)("restore", "a.txt");
  assert.equal((await addWorktree(repo, "new")).how, "reused");
});

test("控えや印を書けなくても、作成は失敗させない（途中で切れたとき、ほかの誰かのものとして残すだけ）", async () => {
  const { repo, folderOf } = repoWithModules();
  // 同じ名前のフォルダを先に置いて、書けなくする
  fs.mkdirSync(path.join(repo, ".git", "hooks"), { recursive: true });
  fs.writeFileSync(path.join(repo, ".git", "hooks", "post-checkout"), '#!/bin/sh\nmkdir "$(git rev-parse --git-dir)/kickoff-note.json" "$(git rev-parse --git-dir)/kickoff-env"\n', { mode: 0o755 });
  let prepared = false;
  await addWorktree(repo, "new", { making: {}, onCreated: async () => void (prepared = true) });
  assert.deepEqual([prepared, fs.statSync(path.join(repo, ".git", "worktrees", "new", "kickoff-env")).isDirectory(), fs.existsSync(folderOf("new"))], [true, true, true]);
});
