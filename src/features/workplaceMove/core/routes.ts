// 作業場所の移動のルート（取り決めは @shared/workplaceMove/contract.ts）: 別のプロジェクトへ移す・作業場所を移す前の確かめと移す予約・AI が予約した移動の取り消し（作業中かは chat の殻で見る）
import { z } from "zod";
import { publicRow, type ReserveTarget } from "@shared/chat/reservation";
import type { Chat } from "@shared/chat/types";
import { moveTargetRefusal } from "@shared/projects/kinds";
import { workplaceMoveContract } from "@shared/workplaceMove/contract";
import type { ProjectMoveBody } from "@shared/workplaceMove/types";
import { implement, type Param } from "@/foundation/core/http/implement";
import { requireProject } from "@/foundation/core/http/lookups";
import { Conflict, Invalid } from "@/foundation/core/errors";
import { branchName } from "@/foundation/core/http/zodParts";
import { worktreeBaseSchema } from "@/foundation/core/workplace/bases";
import { clearFamilyReservations, descendantsOf, discardedInstead, updateChat, type ChatRunner, type ChatStoreDeps } from "@/features/chat/core/index";
import { requireGroupOf } from "@/features/groups/core/index";
import type { WorkplaceMover } from "./move";
import { CHILD_PROJECT_MOVE_REFUSAL } from "./target";
import { workplaceMoveCheck, type WorkplaceUserMoveDeps } from "./userMove";

const projectMoveSchema = z.object({
  project_id: z.number().int().positive(),
  group_id: z.number().int().positive().nullable().optional(),
  archived: z.literal(false).optional(),
}) satisfies z.ZodType<ProjectMoveBody>;

export interface WorkplaceMoveRouteDeps extends Pick<WorkplaceUserMoveDeps, "terminals" | "workplace" | "now" | "moveBases"> {
  store: Pick<ChatStoreDeps, "chats" | "events" | "projects" | "groups">;
  runner: Pick<ChatRunner, "reserveMove" | "requireNoWork" | "requireIdle" | "occupiedBy" | "reservationOf" | "cancelReservations" | "reservedFolders" | "cancelWorkplaceMove">;
  mover: WorkplaceMover;
  chatParam: Param<Chat>;
}

export function workplaceMoveRoutes({ store, runner, mover, terminals, workplace, now, moveBases, chatParam }: WorkplaceMoveRouteDeps) {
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
        if (target.id === chat.project_id) return updateChat({ store, requireNoWork: (id, action) => runner.requireNoWork(id, action) }, chat, { groupId: body.group_id, archived: body.archived });
        // 移せない先（アーカイブしたプロジェクト）は、作業中かを見るより前に理由を返す（移す関数の守りと同じ決まり）
        const refusal = moveTargetRefusal(target);
        if (refusal !== null) throw new Conflict(refusal);
        // 子チャットだけは移さない（親を置いたまま、ほかのプロジェクトの親のないチャットになるため）。移すのはいちばん上の親チャットから
        if (chat.parent_chat_id !== null) throw new Invalid(CHILD_PROJECT_MOVE_REFUSAL);
        if (body.group_id != null) requireGroupOf(store.groups, body.group_id, target.id);
        // 作業場所を移す予約は、移る先が前のプロジェクトのものになるので、先に取りやめる（全員を作業中に数えたあとでは、取りやめた片付けを始められない）
        if (!(await clearFamilyReservations({ store, runner }, chat, "ほかのプロジェクトへ移動"))) throw discardedInstead("ほかのプロジェクトへ移動");
        // 子チャット（子・孫…）も一緒に移す
        const family = descendantsOf(store.chats, chat.id);
        const moved = await mover.moveToProject([chat, ...family].map((c) => c.id), target.id, {
          groupId: body.group_id,
          along: () => void (body.archived === false && chat.archived_at !== null && store.chats.archive(chat.id, false)),
        });
        return moved[0];
      },
    },
    // 移す前の確かめの中身（元の場所に残る変更・そこで動いているターミナル・移す先にできないワークツリー）
    "GET /api/chats/:chatId/workplace": { run: ({ chatId: chat }) => workplaceMoveCheck(moveDeps, chat, requireProject(store, chat.project_id)) },
    // 移動だけの予約を置く（画面の見出しのチップ・右クリックの「作業場所を変更」）。用意を待たずに返す。子チャットは移さない
    "POST /api/chats/:chatId/workplace": {
      body: z.object({ worktree_path: z.string().min(1).nullable(), new_worktree_branch: branchName.optional(), new_worktree_base: worktreeBaseSchema.nullable().optional(), carry: z.boolean().optional() }),
      run: async ({ chatId: chat, body }) => {
        const { worktree_path: folder, new_worktree_branch: branch, new_worktree_base: base = null, carry = false } = body;
        const to: ReserveTarget = branch !== undefined ? { kind: "new", branch, base } : folder === null ? { kind: "main" } : { kind: "existing", path: folder };
        return publicRow(await runner.reserveMove(chat.id, { to, carry }, null));
      },
    },
    // AI が予約した作業場所の移動を取り消す（作業中の様子の予約の取り消し。スマホからも）
    "DELETE /api/chats/:chatId/workplace-move": { run: ({ chatId: chat }) => runner.cancelWorkplaceMove(chat.id) },
  });
}
