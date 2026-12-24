// 作業場所の移動のルート（取り決めは @shared/workplaceMove/contract.ts）: 別のプロジェクトへ移す・作業場所を移す前の確かめと移す・AI が予約した移動の取り消し（作業中かは chat の殻で見る）
import { z } from "zod";
import type { Chat } from "@shared/chat/types";
import { moveTargetRefusal } from "@shared/projects/kinds";
import { workplaceMoveContract } from "@shared/workplaceMove/contract";
import { implement, type Param } from "@/foundation/core/http/implement";
import { requireProject } from "@/foundation/core/http/lookups";
import { Conflict, Invalid } from "@/foundation/core/errors";
import { branchName } from "@/foundation/core/http/zodParts";
import { worktreeBaseSchema } from "@/foundation/core/workplace/bases";
import { descendantsOf, type ChatRunner, type ChatStoreDeps } from "@/features/chat/core/index";
import type { createMover } from "./move";
import { CHILD_PROJECT_MOVE_REFUSAL } from "./target";
import { planUserWorkplaceMove, workplaceMoveCheck, type WorkplaceUserMoveDeps } from "./userMove";

export interface WorkplaceMoveRouteDeps extends Pick<WorkplaceUserMoveDeps, "terminals" | "workplace" | "now" | "moveBases"> {
  store: Pick<ChatStoreDeps, "chats" | "events" | "projects">;
  runner: Pick<ChatRunner, "requireIdle" | "withIdleChats" | "reservedFolders" | "cancelWorkplaceMove">;
  move: ReturnType<typeof createMover>;
  chatParam: Param<Chat>;
}

export function workplaceMoveRoutes({ store, runner, move, terminals, workplace, now, moveBases, chatParam }: WorkplaceMoveRouteDeps) {
  // 作業場所を移す（画面の見出しのチップ・右クリックの「作業場所を変更」）。子チャットは移さない
  const moveDeps = { store, reservedFolders: () => runner.reservedFolders(), terminals, workplace, now, moveBases };
  return implement(workplaceMoveContract, {
    context: { chatId: chatParam },
    // 別のプロジェクトへ移す（右クリックの「プロジェクトを移動」）。作業フォルダが変わるので、会話を新しいセッションに写して区切りを置く（子チャットもそれぞれ）
    "POST /api/chats/:chatId/move": {
      body: z.object({ project_id: z.number().int().positive() }),
      run: async ({ chatId: chat, body }) => {
        const target = requireProject(store, body.project_id);
        if (target.id === chat.project_id) return chat;
        // 移せない先（アーカイブしたプロジェクト）は、作業中かを見るより前に理由を返す（移す関数の守りと同じ決まり）
        const refusal = moveTargetRefusal(target);
        if (refusal !== null) throw new Conflict(refusal);
        // 子チャットだけは移さない（親を置いたまま、ほかのプロジェクトの親のないチャットになるため）。移すのはいちばん上の親チャットから
        if (chat.parent_chat_id !== null) throw new Invalid(CHILD_PROJECT_MOVE_REFUSAL);
        // 子チャット（子・孫…）も一緒に移す。1 件ずつ会話を写すので、済むまで全員を作業中に数える（まだ順の来ていないチャットが始めた作業を、途中で移さないため）
        const family = descendantsOf(store.chats, chat.id);
        const to = { worktreePath: null, projectId: target.id, reason: "project_moved" } as const;
        return runner.withIdleChats([chat, ...family].map((c) => c.id), "move_workplace", "移動", async () => {
          for (const c of family) await move(c.id, to);
          return move(chat.id, to);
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
