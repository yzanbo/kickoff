// ワークツリーのルート（取り決め @shared/worktrees/contract.ts）。手続きは WorktreeService、消すのは WorktreeRemover
import { z } from "zod";
import type { Project } from "@shared/projects/types";
import type { BranchSuggestBody } from "@shared/git/types";
import { localRef } from "@shared/foundation/worktreeBase";
import { worktreesContract } from "@shared/worktrees/contract";
import type { MoveBases } from "@/features/chat/core/index";
import { removalInfo } from "@/features/worktrees/core/inspect";
import type { WorktreeRemover } from "@/features/worktrees/core/remove";
import type { WorktreeTerminalsPort } from "@/features/worktrees/core/removeTypes";
import type { WorktreeService } from "@/features/worktrees/core/service";
import { implement, type Param } from "@/foundation/core/http/implement";
import { branchName, folderPath, workdirQuery } from "@/foundation/core/http/zodParts";
import { readBaseChoices, worktreeBaseSchema } from "@/foundation/core/workplace/bases";

/** ブランチ名の案を頼む本文（やりたいことの概要） */
const branchSuggestSchema = z.object({ summary: z.string().trim().min(1).max(4000) }) satisfies z.ZodType<BranchSuggestBody>;

/** ルートが使うもの */
interface WorktreeRouteDeps {
  projectParam: Param<Project>;
  service: WorktreeService;
  remover: WorktreeRemover;
  moveBases: Pick<MoveBases, "reservedBy" | "plannedNames">;
  /** ワークツリーの DB から作った接続（database が登録する。名前だけ） */
  connectionsIn: (folder: string) => { id: number; name: string }[];
  /** 内蔵ターミナル（terminal が登録した関数。なければ数えない） */
  terminals: () => WorktreeTerminalsPort | null;
}

/**
 * ワークツリー（一覧・作る・消す）。PR がマージされたあとの片付けは、ブランチも消す（delete_branch）「消す」。
 * 新しいワークツリーのブランチ名の案は branch-suggestions（やりたいことの概要から、プロジェクトの AI に 1 回だけ聞く）
 */
export function worktreeRoutes({ projectParam, service, remover, moveBases, connectionsIn, terminals }: WorktreeRouteDeps) {
  return implement(worktreesContract, {
    context: { projectId: projectParam },
    "GET /api/projects/:projectId/git/worktrees": { run: ({ projectId }) => service.list(projectId) },
    "POST /api/projects/:projectId/git/branch-suggestions": { body: branchSuggestSchema, run: ({ projectId, body }) => service.suggestBranches(projectId, body.summary) },
    // 元に選べるブランチと、その作業場所のはじめの元（履歴の git/refs は、追いかける先との差や退避まで読むので使わない）
    "GET /api/projects/:projectId/git/worktree-bases": { query: workdirQuery, run: ({ projectId, workdir }) => readBaseChoices(projectId.repo_path, workdir, moveBases.plannedNames(projectId.repo_path)) },
    // 作ったら、ポートの範囲と組の名前を割り当てる（ワークツリーの実行環境）
    "POST /api/projects/:projectId/git/worktrees": {
      body: z.object({ branch: branchName, base: worktreeBaseSchema.nullable().default(null) }),
      run: async ({ projectId: project, body }) => service.present(project, (await service.create(project, body.branch, { base: body.base })).list),
    },
    "POST /api/projects/:projectId/git/worktrees/env-setup": { body: z.object({ path: folderPath }), run: ({ projectId, body }) => service.startEnvSetup(projectId, body.path) },
    // 消す前の確かめ（コミットしていない変更・プッシュしていないコミット・開いている内蔵ターミナル）と、このワークツリーの DB から作った接続（消す確認の「この接続も消す」。名前だけ）
    "GET /api/projects/:projectId/git/worktrees/info": {
      query: z.object({ path: folderPath }),
      run: async ({ projectId: { repo_path: repo }, query }) => {
        const info = await removalInfo(repo, query.path, (root) => terminals()?.in(root, null) ?? []);
        const held = info.branch === null ? null : await moveBases.reservedBy(repo, [localRef(info.branch)]);
        return { ...info, moving_from: held?.chat ?? null, db_connections: connectionsIn(query.path) };
      },
    },
    /**
     * ワークツリーを消す（down_volumes: Kickoff が組の名前を割り当てたワークツリーなら、その組のコンテナとデータも docker compose down -v で消す。
     * drop_db_connections: 消さなければ、どのワークツリーのものかだけ外す。close_terminals: そのフォルダで開いている内蔵ターミナルも止める。省けば止める =
     * 画面の確認は最初からチェックを入れておき、AI の後始末も止めるのと同じ）。ポートの範囲は空ける。中身は AI の finish_worktree と同じ WorktreeRemover
     * （フォルダは git の管理フォルダごと Kickoff のゴミ箱に 3 日残す。そこで作業していたチャットは本体に戻してお知らせを残す）。すぐ済ませる手順で、残ったワークツリーの一覧と
     * 裏で続ける後片付けの ID を返す（pull_main: 本体を最新にするのも後片付けで。window_id は後片付けの知らせにそのまま載せる。seen_branch: 確認で見せたブランチ。替わっていれば断る）
     */
    "POST /api/projects/:projectId/git/worktrees/remove": {
      body: z.object({
        path: folderPath,
        force: z.boolean().default(false),
        delete_branch: z.boolean().default(false),
        down_volumes: z.boolean().default(false),
        drop_db_connections: z.boolean().default(false),
        close_terminals: z.boolean().default(true),
        pull_main: z.boolean().default(false),
        window_id: z.string().min(1).max(100).nullable().default(null),
        seen_branch: z.string().min(1).nullable().optional(),
      }),
      run: async ({ projectId: project, body }) => {
        const { worktrees, cleanupId, warning } = await remover.remove(project, body.path, {
          force: body.force,
          deleteBranch: body.delete_branch,
          downVolumes: body.down_volumes,
          dropDbConnections: body.drop_db_connections,
          remote: null,
          closeTerminals: body.close_terminals,
          pullMain: body.pull_main,
          byChatId: null,
          windowId: body.window_id,
          ...(body.seen_branch !== undefined ? { seen: { branch: body.seen_branch } } : {}),
        });
        return { worktrees: await service.present(project, worktrees), cleanup_id: cleanupId, warning };
      },
    },
  });
}
