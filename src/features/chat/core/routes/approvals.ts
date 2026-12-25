// 回答待ちのルート（取り決めは @shared/chat/contract.ts の approvalContract）: ツールの承認依頼・AI からの質問・再開するかの確かめ（一覧と回答）
import { z } from "zod";
import { approvalContract } from "@shared/chat/contract";
import { answeredByCard, asksInTurn, type ApprovalDecision, type ApprovalDecisionBody } from "@shared/chat/approvalTypes";
import { Conflict } from "@/foundation/core/errors";
import type { ChatRunPort } from "@/features/chat/core/run/runnerTypes";
import { WorkplaceHeld } from "@/features/chat/core/run/workplaceHolds";
import type { ChatRouteDeps } from "./deps";
import { implement } from "@/foundation/core/http/implement";
import { attachmentsSchema } from "./schemas";
import { optionalId } from "@/foundation/core/http/zodParts";

const decisionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("allow") }),
  z.object({ action: z.literal("allow_always") }),
  z.object({ action: z.literal("deny"), message: z.string().max(5000).optional(), attachments: attachmentsSchema.optional() }),
  z.object({
    action: z.literal("answer"),
    answers: z.record(z.string(), z.union([z.string(), z.array(z.string())])),
    response: z.string().max(5000).optional(),
    attachments: z.record(z.string(), attachmentsSchema).optional(),
  }),
]);

export function approvalRoutes({ approvals, attachments: files, runner }: Pick<ChatRouteDeps, "approvals" | "attachments"> & { runner: Pick<ChatRunPort, "occupiedBy"> }) {
  return implement(approvalContract, {
    context: { approvalId: { parse: (raw: string) => raw } },
    "GET /api/approvals": { query: z.object({ project_id: optionalId }), run: ({ query }) => approvals.list({ projectId: query.project_id }) },
    "POST /api/approvals/:approvalId": {
      body: decisionSchema,
      run: async ({ approvalId, body }) => {
        // プロジェクトの信頼は入力欄の上の信頼の確かめで答える（カードの答えでは信頼を決めない。カードを描かない古い画面から答えられても、止めた送信待ちが宙に浮かないように）
        const asked = approvals.list().find((a) => a.id === approvalId);
        if (asked && !answeredByCard(asked)) throw new Conflict("プロジェクトの信頼は、チャットの入力欄の上の信頼の確かめで答えてください");
        // 止まった作業を「再開する」は、作業場所の片付け中なら断る（カードは残るので、片付けが済んでから押せる。「やめる」は断らない）
        if (asked && !asksInTurn(asked) && body.action !== "deny" && runner.occupiedBy(asked.chat_id) === "held") throw new WorkplaceHeld();
        let decision: ApprovalDecision = body;
        // 「その他」に添えた添付は、回答の文にパスを書き添えてから渡す（Claude Code には文字の回答しか渡せない）
        if (body.action === "answer" && body.attachments) {
          const { attachments, ...rest } = body;
          // AI には添付のパスを書き添えた回答を渡し、チャットの記録には選んだままの回答と添付を残す
          decision = { ...rest, answers: await files.answers(rest.answers, attachments), plain: rest.answers, attachments };
        }
        if (body.action === "deny") decision = await denyDecision(body, files);
        // もう待っていない（回答済み・中断済み）なら 409。回答した依頼は一覧から消えるので、返すものはない
        approvals.resolve(approvalId, decision);
      },
    },
  });
}

/**
 * 拒否の理由（画面・スマホが書いた理由と添付）を、AI に渡す文と記録に残す形にする。AI には添付のパスを書き添えた理由を、
 * 記録（plain）には書いたままの理由を渡す。理由も添付もなければ、理由なしの拒否のまま（AI には既定の「拒否しました」が届く）
 */
async function denyDecision(body: Extract<ApprovalDecisionBody, { action: "deny" }>, files: ChatRouteDeps["attachments"]): Promise<ApprovalDecision> {
  const plain = body.message?.trim() ?? "";
  const attachments = body.attachments?.length ? body.attachments : undefined;
  if (!plain && !attachments) return { action: "deny" };
  const message = attachments ? await files.promptNote(plain, attachments, null) : plain;
  return { action: "deny", ...(message ? { message } : {}), ...(plain ? { plain } : {}), ...(attachments ? { attachments } : {}) };
}
