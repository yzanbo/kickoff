// 用意の途中でアプリが終了したところを作る（片付けのテストで使う）。テストからだけ使う
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { setup } from "@/app/core/testing/testServer";
import { gitIn } from "@/foundation/core/testing/gitRepo";
import { worktreePathFor } from "@/foundation/core/workplace/worktrees";
import { chatOf } from "@/features/chat/core/testing";
import { mainChat } from "@/features/workplaceMove/core/testing";
import { cleanupForRetry, cleanupWork } from "./cleanup";
import { makeSteps } from "./run";
import { readWork, type MoveWork } from "./work";

export const BRANCH = "feat/x";
export const CLEAN = { note: null, done: true };

interface Crash {
  change?: (repo: string) => void;
  carry?: boolean;
  /** 控えたところで終了したことにするか */
  stopAt?: (work: MoveWork) => boolean;
}

/** 用意の手順を流し、アプリが終了したことにする（undo を呼ばない）。控えは、行に保存したのと同じ形で読み直す */
export async function crashed(files: Record<string, string>, { change = () => {}, carry = true, stopAt = () => false }: Crash = {}) {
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
