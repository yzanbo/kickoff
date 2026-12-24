// 片付けの本文の形（zod）。取り決め（@shared/tasks/closing.ts）と同じ形かは、ルートの implement が型で確かめる
import { z } from "zod";
import { CHAT_CLEANUP_ACTIONS } from "@shared/chat/chatCleanup";
import { CLOSING_STATES } from "@shared/tasks/closing";
import { TASK_TEXT_MAX } from "@shared/tasks/types";
import { branchName, folderPath } from "@/foundation/core/http/zodParts";
import type { AlsoDeleting } from "./source";

/** 片付けの本文に書ける、選んだものの数（1 つのタスクが使うワークツリーとブランチの数。取り違えた本文を断るため） */
const PICKS_MAX = 100;

/** コミットの番号（そのまま git の引数になるので、オプションと取り違える文字を通さない） */
const commitSha = z.string().regex(/^[0-9a-f]{40,64}$/);

const spaced = z.string().max(8000);

/** 計画の問い合わせ（どれも空白でつなぐ = ブランチの名前にもコミットの番号にも空白は入らない。deleting = 消すと選んだブランチ・remotes と merged = CountedWith） */
export const closingPlanQuery = z.object({ deleting: spaced.optional(), remotes: spaced.optional(), merged: spaced.regex(/^([0-9a-f]{40,64}( |$))*$/).optional() });

/** 計画の問い合わせから、まとめて除いて数えるものを読む */
export function alsoInQuery({ deleting, remotes, merged }: z.infer<typeof closingPlanQuery>): AlsoDeleting {
  const [a, b, c] = [deleting, remotes, merged].map((text) => (text ?? "").split(" ").filter((part) => part !== ""));
  return { branches: a, remotes: b, merged: c };
}

const counted = z.discriminatedUnion("ok", [z.object({ ok: z.literal(true), count: z.int().min(0) }), z.object({ ok: z.literal(false), reason: z.string() })]);
const lossSchema = z.object({ tip: z.string().nullable(), detached: z.boolean(), changes: counted, unpushed: counted, only_here: counted, has_remote: z.boolean(), pushed: z.boolean() });

const remoteRequest = z.object({ target: z.object({ remote: z.string().regex(/^[^-\s]\S*$/).max(200), branch: branchName }), seen_tip: commitSha });

const worktreePick = z.object({
  kind: z.literal("worktree"),
  path: folderPath,
  branch: branchName.nullable(),
  folder: z.enum(["present", "missing", "replaced"]),
  delete_branch: z.boolean(),
  delete_remote: remoteRequest.nullable(),
  seen: lossSchema,
  down_volumes: z.boolean(),
  drop_db_connections: z.boolean(),
  close_terminals: z.boolean(),
});
const branchPick = z.object({ kind: z.literal("branch"), branch: branchName, delete_remote: remoteRequest.nullable(), seen: lossSchema });
const remoteBranchPick = z.object({ kind: z.literal("remote_branch"), request: remoteRequest });

export const closingBodySchema = z.object({
  to: z.enum(CLOSING_STATES).nullable(),
  cancel_reason: z.string().max(TASK_TEXT_MAX).nullable().optional(),
  chat_action: z.enum(CHAT_CLEANUP_ACTIONS),
  picks: z.array(z.discriminatedUnion("kind", [worktreePick, branchPick, remoteBranchPick])).max(PICKS_MAX),
  counted: z.object({ remotes: z.array(branchName).max(PICKS_MAX * 2), merged: z.array(commitSha).max(PICKS_MAX * 2) }),
  window_id: z.string().min(1).max(100).nullable(),
});
