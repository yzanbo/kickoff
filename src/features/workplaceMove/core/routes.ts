// 作業場所の移動のルート（取り決めは @shared/workplaceMove/contract.ts）: 別のプロジェクトへ移す・作業場所を移す前の確かめと移す・AI が予約した移動の取り消し（作業中かは chat の殻で見る）
import { z } from "zod";
import type { Chat } from "@shared/chat/types";
import { moveTargetRefusal } from "@shared/projects/kinds";
import { workplaceMoveContract } from "@shared/workplaceMove/contract";
import type { ProjectMoveBody } from "@shared/workplaceMove/types";
import { implement, type Param } from "@/foundation/core/http/implement";
import { requireProject } from "@/foundation/core/http/lookups";
import { Conflict, Invalid } from "@/foundation/core/errors";
import { branchName } from "@/foundation/core/http/zodParts";
import { worktreeBaseSchema } from "@/foundation/core/workplace/bases";
import { descendantsOf, updateChat, type ChatRunner, type ChatStoreDeps } from "@/features/chat/core/index";
import { requireGroupOf } from "@/features/groups/core/index";
import type { createMover } from "./move";
import { CHILD_PROJECT_MOVE_REFUSAL } from "./target";
import { planUserWorkplaceMove, workplaceMoveCheck, type WorkplaceUserMoveDeps } from "./userMove";

const projectMoveSchema = z.object({
  project_id: z.number().int().positive(),
  group_id: z.number().int().positive().nullable().optional(),
  archived: z.literal(false).optional(),
}) satisfies z.ZodType<ProjectMoveBody>;

export interface WorkplaceMoveRouteDeps extends Pick<WorkplaceUserMoveDeps, "terminals" | "workplace" | "now" | "moveBases"> {
  store: Pick<ChatStoreDeps, "chats" | "events" | "projects" | "groups">;
  runner: Pick<ChatRunner, "requireIdle" | "withIdleChats" | "reservedFolders" | "cancelWorkplaceMove">;
  move: ReturnType<typeof createMover>;
  chatParam: Param<Chat>;
}

export function workplaceMoveRoutes({ store, runner, move, terminals, workplace, now, moveBases, chatParam }: WorkplaceMoveRouteDeps) {
  // 作業場所を移す（画面の見出しのチップ・右クリックの「作業場所を変更」）。子チャットは移さない
  const moveDeps = { store, reservedFolders: () => runner.reservedFolders(), terminals, workplace, now, moveBases };
  return implement(workplaceMoveContract, {
    context: { chatId: chatParam },
    // 別のプロジェクトへ移す（右クリックの「プロジェクトを移動」・ほかのプロジェクトやそのグループへのドラッグ）。作業フォルダが変わるので、会話を新しいセッションに写して
    // 区切りを置く（子チャットもそれぞれ）。グループに入れる・アーカイブから戻すのも 1 回で頼めるようにして、移っただけのチャットを残さない
    "POST /api/chats/:chatId/move": {
      body: projectMoveSchema,
      run: async ({ chatId: chat, body }) => {
        const target = requireProject(store, body.project_id);
        // もうそのプロジェクトにあれば、移すほかのことだけをする
        if (target.id === chat.project_id) return updateChat({ store, requireIdle: (id, action) => runner.requireIdle(id, action) }, chat, { groupId: body.group_id, archived: body.archived });
        // 移せない先（アーカイブしたプロジェクト）は、作業中かを見るより前に理由を返す（移す関数の守りと同じ決まり）
        const refusal = moveTargetRefusal(target);
        if (refusal !== null) throw new Conflict(refusal);
        // 子チャットだけは移さない（親を置いたまま、ほかのプロジェクトの親のないチャットになるため）。移すのはいちばん上の親チャットから
        if (chat.parent_chat_id !== null) throw new Invalid(CHILD_PROJECT_MOVE_REFUSAL);
        if (body.group_id != null) requireGroupOf(store.groups, body.group_id, target.id);
        // 子チャット（子・孫…）も一緒に移す。1 件ずつ会話を写すので、済むまで全員を作業中に数える（まだ順の来ていないチャットが始めた作業を、途中で移さないため）
        const family = descendantsOf(store.chats, chat.id);
        const to = { worktreePath: null, projectId: target.id, reason: "project_moved" } as const;
        return runner.withIdleChats([chat, ...family].map((c) => c.id), "move_workplace", "移動", async () => {
          for (const c of family) await move(c.id, to);
          const moved = await move(chat.id, { ...to, groupId: body.group_id });
          return body.archived === false && moved.archived_at !== null ? store.chats.archive(chat.id, false) : moved;
        });
      },
    },
    // 移す前の確かめの中身（元の場所に残る変更・そこで動いているターミナル・移す先にできないワークツリー）
    "GET /api/chats/:chatId/workplace": { run: ({ chatId: chat }) => workplaceMoveCheck(moveDeps, chat, requireProject(store, chat.project_id)) },
    "POST /api/chats/:chatId/workplace": {
      body: z.object({ worktree_path: z.string().min(1).nullable(), new_worktree_branch: branchName.optional(), new_worktree_base: worktreeBaseSchema.nullable().optional(), carry: z.boolean().optional() }),
      run: async ({ chatId: chat, body }) => {
        runner.requireIdle(chat.id, "作業場所の変更");
        const { input, steps } = await planUserWorkplaceMove(moveDeps, chat, requireProject(store, chat.project_id), body);
        const moved = await move(chat.id, input, steps);
        return { chat: moved, carry: store.events.workplaceMoves(chat.id).at(-1)?.data.carry ?? null };
      },
    },
    // AI が予約した作業場所の移動を取り消す（作業中の様子の予約の取り消し。スマホからも）
    "DELETE /api/chats/:chatId/workplace-move": { run: ({ chatId: chat }) => runner.cancelWorkplaceMove(chat.id) },
  });
}
