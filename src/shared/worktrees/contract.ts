// ワークツリーの取り決め（一覧・ブランチ名の案・作る・［AI で整える］・消す前の確かめ・消す）。ルートは src/features/worktrees/core/routes/worktrees.ts
// 作る・消すと、そのあとの一覧（実行環境と作業場所の色つき）を返す。PR の知らせ（/api/worktree-prs）はまだ取り決めの外（P8-2d で github へ）。
// 全変更の数（allChangesContract）は src/features/worktrees/core/routes/allChanges.ts、後片付け（worktreeCleanupsContract）は routes/cleanups.ts
import { empty, route, type Contract } from "@shared/foundation/contract";
import type { BranchSuggestBody, BranchSuggestions, WorktreeRemovalInfo } from "@shared/git/types";
import type { GitWorktree } from "@shared/foundation/workplace";
import type { WorktreeCleanupStatus } from "./cleanup";
import type { WorktreeEnvSetupBody, WorktreeEnvSetupResult } from "./envTypes";
import type { AllChanges } from "./types";

/**
 * 消し方（force: コミットしていない変更があっても消す。delete_branch: 取り出していたブランチも消す = PR がマージされたあとの片付け。
 * down_volumes: Kickoff が組の名前を割り当てたワークツリーなら、その組のコンテナとデータも消す。drop_db_connections: このワークツリーの DB から作った接続も消す。
 * close_terminals: そのワークツリーのフォルダ（とその中）で開いている内蔵ターミナルも止める（省けば true = 画面の確認の最初のチェックと AI の後始末と同じ）。
 * pull_main: 消したあと本体を最新にする = PR がマージされたあとの片付け。window_id: 頼んだウィンドウの ID（後片付けの知らせ worktree_cleanup にそのまま載る。省けば null = メインのウィンドウ））
 */
export interface WorktreeRemoveBody {
  path: string;
  force?: boolean;
  delete_branch?: boolean;
  down_volumes?: boolean;
  drop_db_connections?: boolean;
  close_terminals?: boolean;
  pull_main?: boolean;
  window_id?: string | null;
}

/** 消した結果（すぐ済ませる手順まで済んだあとの一覧と、裏で続ける後片付けの ID。後片付けがなければ null） */
export interface WorktreeRemoveResult {
  worktrees: GitWorktree[];
  cleanup_id: string | null;
}

export const worktreesContract = {
  /** 一覧（Git で管理していないフォルダは空。HEAD の見張りもここで一覧に合わせる） */
  "GET /api/projects/:projectId/git/worktrees": route<never, GitWorktree[]>(),
  /** やりたいことの概要から、新しいワークツリーのブランチ名の案（AI に 1 回だけ聞く） */
  "POST /api/projects/:projectId/git/branch-suggestions": route<BranchSuggestBody, BranchSuggestions>(),
  "POST /api/projects/:projectId/git/worktrees": route<{ branch: string }, GitWorktree[]>({ status: 201 }),
  /** ［AI で整える］（覚えのないワークツリーなら先に手順を流し、そのワークツリーでチャットを始める） */
  "POST /api/projects/:projectId/git/worktrees/env-setup": route<WorktreeEnvSetupBody, WorktreeEnvSetupResult>({ status: 201 }),
  /** 消す前の確かめ（コミットしていない変更・プッシュしていないコミット・このワークツリーの DB から作った接続・開いている内蔵ターミナル） */
  "GET /api/projects/:projectId/git/worktrees/info": route<never, WorktreeRemovalInfo, { path: string }>(),
  /** 消す（すぐ済ませる手順で返し、後片付けは裏で続けて worktree_cleanup で知らせる。消している途中・後片付けの途中のワークツリーは 409） */
  "POST /api/projects/:projectId/git/worktrees/remove": route<WorktreeRemoveBody, WorktreeRemoveResult>(),
} as const satisfies Contract;

/** 後片付け（消したあと裏で続ける手順）の取り決め。ルートは src/features/worktrees/core/routes/cleanups.ts */
export const worktreeCleanupsContract = {
  /** 動いている後片付けと、前の終了で打ち切ってできなかった後片付け（画面が起動したときに読んで知らせる） */
  "GET /api/worktree-cleanups": route<never, WorktreeCleanupStatus>(),
  /** できなかった後片付けを知らせ終えた（一覧から外す） */
  "DELETE /api/worktree-cleanups/leftovers/:leftoverId": empty(),
} as const satisfies Contract;

/** 全変更の数のクエリ（projects はプロジェクトの ID を , でつないだもの。返す並びもこの順） */
export interface AllChangesQuery {
  projects: string;
}

export const allChangesContract = {
  /**
   * 渡したプロジェクトの作業場所（本体・ワークツリー）ごとの、コミットしていない変更・プッシュしていないコミット・このブランチにしかないコミットの数。
   * もうない・アーカイブした・共通のプロジェクトは外す。同時に流す git の数はコアが絞る
   */
  "GET /api/worktree-changes": route<never, AllChanges, AllChangesQuery>(),
} as const satisfies Contract;
