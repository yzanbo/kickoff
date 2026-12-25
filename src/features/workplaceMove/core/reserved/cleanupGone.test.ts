// 片付け: フォルダを手で消された・外付けのディスクが外れている・手が入って残したあとの 2 回目・フックが作ったもの
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import { commitFile, gitIn, moveToMissingDisk } from "@/foundation/core/testing/gitRepo";
import { BRANCH, CLEAN, crashed } from "./testing";

test("作りかけのフォルダを手で消していたら、Git の記録とブランチを外して済みにし、同じ名前でやり直せる。ブランチのコミットが進んでいれば、ブランチは残す", async () => {
  for (const change of [{}, { ready: false, mark: null }, { how: "checked_out" }, { how: "checked_out", ready: false, mark: null }] as const) {
    const t = await crashed({ "a.txt": "a\n" }, { carry: false });
    fs.rmSync(t.folder, { recursive: true });
    assert.deepEqual([await t.retry(BRANCH, change), t.git("worktree", "list").includes(t.folder), t.branches() === ""], [CLEAN, false, !("how" in change)], JSON.stringify(change));
    t.git("worktree", "add", "-q", ...("how" in change ? [t.folder, BRANCH] : ["-b", BRANCH, t.folder]));
  }
  // もうあるブランチの、用意の済んだワークツリーも、フォルダがなければ「残しました」と言わない
  const old = await crashed({ "a.txt": "a\n" }, { carry: false });
  fs.rmSync(old.folder, { recursive: true });
  assert.deepEqual([await old.clean({ how: "checked_out" }), old.branches() !== ""], [CLEAN, true]);
  const t = await crashed({ "a.txt": "a\n" }, { carry: false });
  commitFile(t.folder, "a.txt", "進めた\n", "進めた");
  fs.rmSync(t.folder, { recursive: true });
  assert.match((await t.clean()).note ?? "", /消さずに残しました/);
  assert.notEqual(t.branches(), "");
});

test("フォルダがなくても、外付けのディスクが外れているだけ・利用者がロックしているなら、記録を外さず、理由を添えてあとでもう一度片付ける", async () => {
  const t = await crashed({ "a.txt": "a\n" }, { carry: false });
  const folder = moveToMissingDisk(t.folder);
  const off = await t.clean({ folder });
  assert.deepEqual([off.done, /ディスク「kickoff-test-no-disk」が見えません/.test(off.note ?? ""), t.git("worktree", "list").includes(folder)], [false, true, true], off.note ?? "");
  const l = await crashed({ "a.txt": "a\n" }, { carry: false });
  l.git("worktree", "lock", "--reason", "使う", l.folder);
  fs.rmSync(l.folder, { recursive: true });
  const locked = await l.clean();
  assert.deepEqual([locked.done, /ロックされています/.test(locked.note ?? ""), l.branches() !== ""], [false, true, true], locked.note ?? "");
});

test("ブランチのない状態で使っていたワークツリーは、フォルダがなくても記録を外さない（外すと、中のコミットを見つけられなくなる）", async () => {
  const t = await crashed({ "a.txt": "a\n" }, { carry: false });
  const git = gitIn(t.folder);
  git("checkout", "-q", "--detach");
  git("commit", "-q", "--allow-empty", "-m", "mine");
  const sha = git("rev-parse", "HEAD").trim();
  fs.rmSync(t.folder, { recursive: true });
  assert.match((await t.clean()).note ?? "", /消さずに残しました/);
  assert.ok(t.git("worktree", "list", "--porcelain").includes(sha));
});

test("手が入って残したあとも、もう一度片付ければ、足りないファイルがあるかもしれないと伝える。置いたファイルがなくなれば、続きから消す", async () => {
  const t = await crashed({ "a.txt": "a\n", "b.txt": "b\n" }, { carry: false });
  t.git("worktree", "lock", "--reason", "kickoff-removing", t.folder);
  fs.rmSync(path.join(t.folder, "b.txt"));
  const mine = path.join(t.folder, "mine.txt");
  fs.writeFileSync(mine, "自分の\n");
  for (let i = 0; i < 2; i += 1) assert.match((await t.retry(BRANCH)).note ?? "", /足りないファイルがあるかもしれません.*予約をやめてから片付けるか、別の名前/);
  assert.match((await t.clean()).note ?? "", /消さずに残しました.*足りないファイルがあるかもしれません/);
  fs.rmSync(mine);
  assert.deepEqual([await t.retry(BRANCH), t.branches(), fs.existsSync(t.folder)], [CLEAN, "", false]);
});

test("用意が済む前にやめても、取り出しのフックが作ったものは手が入ったうちに数えない", async () => {
  const t = await crashed(
    { "a.txt": "a\n", ".gitignore": "dist/\n" },
    {
      carry: false,
      change: (repo) => {
        fs.mkdirSync(path.join(repo, ".git", "hooks"), { recursive: true });
        fs.writeFileSync(path.join(repo, ".git", "hooks", "post-checkout"), "#!/bin/sh\nmkdir -p dist\necho x > dist/out.js\n", { mode: 0o755 });
      },
    },
  );
  assert.deepEqual([await t.clean({ ready: false, mark: null }), fs.existsSync(t.folder)], [CLEAN, false]);
});

test("Kickoff が作る・消す途中の印が残ったまま、フォルダを手で消していたら、利用者のロックと見ずに、記録とブランチを外す", async () => {
  for (const [reason, change] of [["kickoff-removing", {}], ["initializing", { ready: false, mark: null }]] as const) {
    const t = await crashed({ "a.txt": "a\n" }, { carry: false });
    t.git("worktree", "lock", "--reason", reason, t.folder);
    fs.rmSync(t.folder, { recursive: true });
    assert.deepEqual([await t.clean(change), t.git("worktree", "list").includes(t.folder), t.branches()], [CLEAN, false, ""], reason);
  }
});
