// 片付けの本文の形（zod）。取り決め（@shared/tasks/closing.ts）と同じ形かは、ルートの implement が型で確かめる
import { z } from "zod";
import { CLOSING_STATES } from "@shared/tasks/closing";
import { TASK_TEXT_MAX } from "@shared/tasks/types";
import { branchName, folderPath } from "@/foundation/core/http/zodParts";

/** 片付けの本文に書ける、選んだものの数（1 つのタスクが使うワークツリーとブランチの数。取り違えた本文を断るため） */
const PICKS_MAX = 100;

/** ?deleting= の、空白でつないだブランチの名前（ブランチの名前に空白は入らない） */
export const closingPlanQuery = z.object({ deleting: z.string().max(8000).optional() });

const counted = z.discriminatedUnion("ok", [z.object({ ok: z.literal(true), count: z.int().min(0) }), z.object({ ok: z.literal(false), reason: z.string() })]);
const lossSchema = z.object({ tip: z.string().nullable(), detached: z.boolean(), changes: counted, unpushed: counted, only_here: counted, has_remote: z.boolean(), pushed: z.boolean() });

const worktreePick = z.object({
  kind: z.literal("worktree"),
  path: folderPath,
  branch: branchName.nullable(),
  folder: z.enum(["present", "missing", "replaced"]),
  delete_branch: z.boolean(),
  seen: lossSchema,
  down_volumes: z.boolean(),
  drop_db_connections: z.boolean(),
  close_terminals: z.boolean(),
});
const branchPick = z.object({ kind: z.literal("branch"), branch: branchName, seen: lossSchema });

export const closingBodySchema = z.object({
  to: z.enum(CLOSING_STATES).nullable(),
  cancel_reason: z.string().max(TASK_TEXT_MAX).nullable().optional(),
  archive_chats: z.boolean(),
  picks: z.array(z.discriminatedUnion("kind", [worktreePick, branchPick])).max(PICKS_MAX),
  window_id: z.string().min(1).max(100).nullable(),
});
