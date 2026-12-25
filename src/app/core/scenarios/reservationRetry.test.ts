// 機能をまたぐ筋書き: 片付けに失敗した予約の［やり直す］（chat × workplaceMove × worktrees）。本物の Git で確かめる
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import { setup, until } from "@/app/core/testing/testServer";
import { eventsOf, untilPlaced } from "@/features/chat/core/testing";
import { gitIn, gitRepo } from "@/foundation/core/testing/gitRepo";
import { worktreePathFor } from "@/foundation/core/workplace/worktrees";

const SLOW = 20_000;

test("もうあるブランチの作りかけに手が入っていれば、［やり直す］は始めずに止まり、場所を出す。別の名前にすれば、そこで始まる", async () => {
  const t = setup({ features: ["workplaceMove", "terminal", "worktrees", "childChats"] });
  const repo = t.project.repo_path;
  gitRepo({ dir: repo, files: { "a.txt": "a\n", "b.txt": "b\n" } });
  const git = gitIn(repo);
  git("branch", "feat/old");
  // 取り出したところで、利用者がワークツリーをロックする（片付けに失敗させる）。取りやめるまで待つ
  const hook = path.join(repo, ".git", "hooks", "post-checkout");
  const go = path.join(repo, ".git", "go");
  fs.mkdirSync(path.dirname(hook), { recursive: true });
  fs.writeFileSync(hook, `#!/bin/sh\ngit worktree lock --reason x .\nuntil [ -e '${go}' ]; do sleep 0.05; done\n`, { mode: 0o755 });
  const { body: chat } = await t.api("POST /api/projects/:projectId/chats", { params: { projectId: t.project.id }, body: { text: "直して", new_worktree_branch: "feat/old" } });
  const row = () => t.runner.reservationOf(chat.id);
  const folder = await worktreePathFor(repo, "feat/old");
  await until(() => /locked x/.test(git("worktree", "list", "--porcelain")), SLOW);
  t.runner.cancelReservation(chat.id, row()!.id);
  fs.writeFileSync(go, "");
  await until(() => row()?.move.cleanup_failed === true, SLOW);

  fs.rmSync(hook);
  git("worktree", "unlock", folder);
  fs.writeFileSync(path.join(folder, "a.txt"), "直した\n");
  fs.rmSync(path.join(folder, "b.txt"));
  await t.runner.startReservation(chat.id, row()!.id);
  await until(() => row()?.move.wait === "failed" && !t.runner.isBusy(chat.id), SLOW);
  const { error, fix, work } = row()!.move;
  assert.deepEqual([error?.includes(folder), /足りないファイルがあるかもしれません/.test(error ?? ""), fix, work !== null], [true, true, "name", true], error ?? "");
  assert.deepEqual([t.provider.prompts, t.store.chats.get(chat.id)?.worktree_path], [[], null]);
  assert.deepEqual([fs.readFileSync(path.join(folder, "a.txt"), "utf8"), fs.existsSync(path.join(folder, "b.txt"))], ["直した\n", false]);

  // 同じ名前を選び直しても、手の入った作りかけを「もうあるワークツリー」として使わない
  await t.runner.startReservation(chat.id, row()!.id, { fix: { to: { kind: "new", branch: "feat/old", base: { kind: "checkout" } }, carry: false } });
  await until(() => row()?.move.wait === "failed" && !t.runner.isBusy(chat.id), SLOW);
  assert.deepEqual([row()?.move.to.kind, row()?.move.fix, t.provider.prompts], ["new", "name", []]);

  await t.runner.startReservation(chat.id, row()!.id, { fix: { to: { kind: "new", branch: "feat/new", base: null }, carry: false } });
  assert.equal(await untilPlaced(t, chat.id), await worktreePathFor(repo, "feat/new"));
  assert.deepEqual(t.provider.prompts, ["直して"]);
  const notices = (await eventsOf(t, chat.id, { types: ["notice"] })).flatMap((e) => (e.type === "notice" ? [e.data.message] : []));
  assert.equal(notices.filter((m) => /「feat\/old」.*残しました/.test(m)).length, 1);
});
