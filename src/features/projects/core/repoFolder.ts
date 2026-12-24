// プロジェクトのフォルダ（本体）を変える手順。HTTP を知らない（ルートは routes.ts）
import { isUserProject } from "@shared/projects/kinds";
import type { Project, ProjectRepoPathBody } from "@shared/projects/types";
import { Conflict } from "@/foundation/core/errors";
import { realPathOrSelf } from "@/foundation/core/system/paths";
import { worktreeMoves } from "@/foundation/core/workplace/worktrees";
import { projectAt, requireNoBusyChat, requireNoFolderLock, requireUserProject, type ProjectsCtx } from "./service";
import { inspectWorkspace, prepareImportedWorkspace } from "./workspace";

/**
 * プロジェクトのフォルダ（本体）を変える（フォルダを移した・別の場所に置き直したとき）。取り込みと同じ決まりで確かめ、
 * ほかのプロジェクトのフォルダなら 409、作業中のチャットがあれば 409。チャット・設定はそのまま引き継ぎ、本体で作業するチャットは次から新しいフォルダで動く
 * （Claude Code の会話は作業フォルダが変わっても続く）。選んだフォルダをそのまま本体にする（git のリポジトリの中のフォルダでもよい）。
 * ワークツリーで作業していたチャットは、同じリポジトリの中で変えたなら同じワークツリーの中の新しいフォルダへ、そうでなければ本体へ付け替える（worktreeMoves）。
 * どのチャットも作業フォルダが変わるので、区切り（作業場所を移した区切り）を置いて会話を新しいセッションに写す
 */
export async function changeProjectFolder(ctx: ProjectsCtx, project: Project, input: Required<ProjectRepoPathBody>): Promise<Project> {
  requireUserProject(project, "フォルダを変えられません");
  // git の初期化（フォルダを書き換える）より前に、重なり・作業中を確かめる
  const info = await inspectWorkspace(input.path);
  if (info.path === realPathOrSelf(project.repo_path)) return project;
  const existing = projectAt(ctx, info.path, project.id);
  if (existing) throw new Conflict(`このフォルダは「${existing.name}」として登録済みです`);
  requireNoBusyChat(ctx, project.id, "フォルダを変えられません");
  return moveRepo(ctx, project, { repo_path: await prepareImportedWorkspace(input.path, input.init_git) });
}

/**
 * 本体のフォルダを変えて、チャットの作業場所を移す（作業フォルダが変わるので、会話を新しいセッションに写して区切りを置く）。
 * チャットは 1 件ずつ写すので、済むまで全部を作業中に数える（まだ順の来ていないチャットが、作業中のまま移らないように。その間に届いた指示は、済んでから送る）
 */
async function moveRepo(ctx: ProjectsCtx, project: Project, folders: { repo_path: string; note_dir?: string | null }): Promise<Project> {
  // ワークツリーで作業していたチャットの付け替え（同じリポジトリなら同じワークツリーの中の新しいフォルダ、そうでなければ本体）
  const moves = await worktreeMoves(project.repo_path, folders.repo_path);
  // 用意（git の初期化など）の間に始まった作業も見る
  requireNoBusyChat(ctx, project.id, "フォルダを変えられません");
  return ctx.hooks.holdChats(project.id, async () => {
    const updated = ctx.projects.update(project.id, folders);
    await ctx.hooks.afterRepoMove(project, moves);
    return updated;
  });
}

/**
 * Kickoff が用意したプロジェクト（共通）のフォルダ（本体とノートのフォルダ）を変える（持ち主の機能だけが呼ぶ。利用者が使う関数は changeProjectFolder で、共通は断る）。
 * 作業中のチャットがあれば 409。本体が変わればチャットは changeProjectFolder と同じく、作業場所を付け替え、区切りを置いて会話を新しいセッションに写す
 * （ノートのフォルダだけなら作業場所は変わらないので、区切りを置かない）
 */
export async function changeOwnedProjectFolder(ctx: ProjectsCtx, project: Project, folders: { repo_path: string; note_dir: string | null }): Promise<Project> {
  if (isUserProject(project)) throw new Conflict("利用者が作ったプロジェクトのフォルダは、プロジェクトの設定から変えてください");
  requireNoBusyChat(ctx, project.id, "フォルダを変えられません");
  if (folders.note_dir !== project.note_dir) requireNoFolderLock(ctx, project.id, "ノートのフォルダを変えられません");
  if (folders.repo_path === project.repo_path) return ctx.projects.update(project.id, folders);
  return moveRepo(ctx, project, folders);
}
