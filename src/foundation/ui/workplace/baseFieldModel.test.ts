import assert from "node:assert/strict";
import { test } from "vitest";
import type { WorktreeBaseChoices } from "@shared/foundation/worktreeBase";
import { baseFieldStateOf, baseOptionsOf, baseValueOf, chosenBase } from "./baseFieldModel";

const SHA = "4ce20bff8".padEnd(40, "0");
const refs = ["refs/remotes/origin/main", "refs/heads/task/0136", "refs/heads/main"];
const free = { refs, in_use: [] };

test("選択肢は手元・リモートの組に分け、組の中の並びは変えない", () => {
  const choices: WorktreeBaseChoices = { refs, initial: { kind: "branch", ref: "refs/heads/main" }, in_use: [] };
  assert.deepEqual(baseOptionsOf(choices), [
    { value: "refs/heads/task/0136", label: "task/0136", group: "手元のブランチ" },
    { value: "refs/heads/main", label: "main", group: "手元のブランチ" },
    { value: "refs/remotes/origin/main", label: "origin/main", group: "リモートのブランチ（最後に取ってきたときの中身）" },
  ]);
});

test("作業場所がブランチから外れていれば、いまのコミットを先頭に足す", () => {
  const initial = { kind: "commit", sha: SHA } as const;
  assert.deepEqual(baseOptionsOf({ refs, initial, in_use: [] })[0], { value: baseValueOf(initial), label: "いまのコミット（4ce20bff8）" });
  assert.deepEqual(baseOptionsOf({ refs: [], initial: null, in_use: [] }), []);
});

test("使っているブランチ（本体の main など）の取り出しと、大文字・小文字だけ違う名前は、決めさせない", () => {
  const using = { refs, in_use: ["refs/heads/main"] };
  assert.deepEqual(baseFieldStateOf("main", using, "checkout"), { disabled: true, note: "本体などの作業場所で使っているブランチなので、取り出せません", blocked: true });
  assert.equal(baseFieldStateOf("task/0136", using, "checkout").blocked, false);
  // git switch Main と打つと、作業場所の答えは「Main」になる
  assert.equal(baseFieldStateOf("main", { refs, in_use: ["refs/heads/Main"] }, "checkout").blocked, true);
  assert.match(baseFieldStateOf("Main", using, "checkout").note ?? "", /「main」と大文字・小文字だけ違う/);
  assert.equal(baseFieldStateOf("Task/0137", using, "refuse").blocked, true);
  assert.equal(baseFieldStateOf("Origin/main", using, "checkout").blocked, false);
});

test("もうある手元のブランチの名前なら、取り出す入口では欄を押せなくし、移す入口では決めさせない", () => {
  assert.deepEqual(baseFieldStateOf("feat/new", free, "refuse"), { disabled: false, note: null, blocked: false });
  assert.deepEqual(baseFieldStateOf("task/0136", free, "checkout"), { disabled: true, note: "もうあるブランチなので、そのまま取り出します", blocked: false });
  assert.equal(baseFieldStateOf("task/0136", free, "refuse").blocked, true);
  // リモートにだけある名前は、手元に新しく作れる
  assert.equal(baseFieldStateOf("origin/main", free, "refuse").blocked, false);
});

test("送る元: 選んだブランチ・いまのコミット・もうあるブランチなら取り出す・選ぶものがなければ null", () => {
  assert.deepEqual(chosenBase("feat/new", refs, "refs/remotes/origin/main"), { kind: "branch", ref: "refs/remotes/origin/main" });
  assert.deepEqual(chosenBase("feat/new", refs, SHA), { kind: "commit", sha: SHA });
  assert.deepEqual(chosenBase("main", refs, "refs/heads/task/0136"), { kind: "checkout" });
  assert.equal(chosenBase("feat/new", [], ""), null);
});
