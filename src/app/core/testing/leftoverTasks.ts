// 残ったワークツリーとブランチの片付けの筋書きの準備: ワークツリーのチャットをつないだ完了確認のタスクと、片付けの操作
import assert from "node:assert/strict";
import type { ClosingBody, ClosingOutcome, ClosingPick, ClosingPlan, RemoteCheckResult } from "@shared/tasks/closing";
import { chatOf, sendAndWait } from "@/features/chat/core/testing";
import { gitRepo } from "@/foundation/core/testing/gitRepo";
import { setup, until } from "./testServer";
import { moveWorkplace } from "@/features/workplaceMove/core/testing";

/** Git のプロジェクトと、完了確認のタスク・ワークツリーのチャット・片付けの操作 */
export function setupLeftovers() {
  const ctx = setup();
  const projectId = ctx.project.id;
  const repo = ctx.project.repo_path;
  const { git } = gitRepo({ dir: repo, files: { "a.txt": "a\n" } });
  const recorded = (number: number) =>
    (ctx.k.db.prepare("SELECT b.name FROM task_branches b JOIN tasks t ON t.id = b.task_id WHERE t.number = ? ORDER BY b.id").all(number) as { name: string }[]).map((r) => r.name);
  /** ワークツリーのチャットを始める */
  const chatIn = async (branch: string) => {
    const id = await sendAndWait(ctx, { projectId, text: "並行で", body: { new_worktree_branch: branch } });
    return { id, wt: (await chatOf(ctx, id)).worktree_path! };
  };
  const link = async (number: number, chatId: number, relink = false) =>
    assert.equal((await ctx.api("POST /api/projects/:projectId/tasks/:number/chats", { params: { projectId, number }, body: { chat_id: chatId, relink } })).status, 201);
  /** 完了確認のタスク（番号は作った順）と、つないだチャット。ブランチが記録されるまで待つ */
  const task = async (number: number, chats: { id: number }[], branches: string[]) => {
    const params = { projectId, number };
    assert.equal((await ctx.api("POST /api/projects/:projectId/tasks", { params: { projectId }, body: { name: `片付け ${number}` } })).status, 201);
    assert.equal((await ctx.api("PATCH /api/projects/:projectId/tasks/:number", { params, body: { state: "done_checking", via: "menu" } })).status, 200);
    for (const { id } of chats) await link(number, id);
    await until(() => recorded(number).length >= branches.length);
    assert.deepEqual(recorded(number).sort(), [...branches].sort());
    return {
      plan: async (query: { deleting?: string; remotes?: string; merged?: string } = {}) => (await ctx.api("GET /api/projects/:projectId/tasks/:number/cleanup", { params, query })).body as ClosingPlan,
      /** GitHub 側の様子 */
      remotes: async () => (await ctx.api("GET /api/projects/:projectId/tasks/:number/cleanup/remotes", { params })).body as RemoteCheckResult[],
      close: async (picks: ClosingPick[], body: Partial<ClosingBody> = {}) =>
        (await ctx.api("POST /api/projects/:projectId/tasks/:number/cleanup", { params, body: { to: "done", chat_action: "keep", picks, counted: { remotes: [], merged: [] }, window_id: null, ...body } })).body as ClosingOutcome,
    };
  };
  /** チャットを本体へ移す（ワークツリーは残る） */
  const leave = async (chatId: number) => assert.equal((await moveWorkplace(ctx, chatId, { worktree_path: null })).status, 200);
  const branches = () => git("for-each-ref", "--format=%(refname:short)", "refs/heads").trim().split("\n");
  const trash = () => ctx.store.trash.list(projectId).map((t) => `${t.kind} ${t.label}`);
  return { ...ctx, repo, git, chatIn, link, task, leave, branches, recorded, trash };
}
