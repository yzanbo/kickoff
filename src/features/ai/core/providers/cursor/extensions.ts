import { asRecord } from "@shared/foundation/record";
import { todoStatusOf } from "@shared/ai/todoStatus";
import type { AcpNotificationContext } from "@/features/ai/core/providers/acp/spec";
import { askApproval, isAllowed, type ApprovalContext } from "@/features/ai/core/permissionMode";

/**
 * Cursor の ACP の独自の頼み（Cursor extension methods。答えを待つもの）を Kickoff のカードに写す:
 * cursor/ask_question = AI からの質問、cursor/create_plan = 計画の承認。
 * 答えの要らない知らせは cursor/update_todos だけを ToDo として受け（cursor/task・cursor/generate_image は読み飛ばす）
 */

interface AskQuestionRequest {
  toolCallId: string;
  title?: string;
  questions: { id: string; prompt: string; options: { id: string; label: string }[]; allowMultiple?: boolean }[];
}

interface CreatePlanRequest {
  toolCallId: string;
  name?: string;
  overview?: string;
  plan: string;
}

async function askQuestion(ctx: ApprovalContext, p: AskQuestionRequest): Promise<unknown> {
  const questions = p.questions.map((q) => ({ question: q.prompt, header: (p.title ?? "質問").slice(0, 12), options: q.options.map((o) => ({ label: o.label, description: "" })), multiSelect: Boolean(q.allowMultiple) }));
  const decision = await askApproval(ctx, { kind: "question", toolName: "AskUserQuestion", input: { questions }, canRemember: false, toolUseId: p.toolCallId });
  if (ctx.signal.aborted) return { outcome: { outcome: "cancelled" } };
  if (decision.action !== "answer") return { outcome: { outcome: "skipped", reason: decision.action === "deny" ? decision.message || "利用者が答えませんでした" : "利用者が答えませんでした" } };
  const answers = p.questions.map((q) => {
    const answer = decision.answers[q.prompt];
    const labels = answer === undefined ? [] : Array.isArray(answer) ? answer : [answer];
    return { questionId: q.id, selectedOptionIds: q.options.filter((o) => labels.includes(o.label)).map((o) => o.id) };
  });
  return { outcome: { outcome: "answered", answers } };
}

async function createPlan(ctx: ApprovalContext, p: CreatePlanRequest): Promise<unknown> {
  const decision = await askApproval(ctx, {
    kind: "permission",
    toolName: "ExitPlanMode",
    input: { plan: p.plan },
    title: p.name ? `計画「${p.name}」を進めてよいですか` : "この計画で進めてよいですか",
    ...(p.overview ? { description: p.overview } : {}),
    canRemember: false,
    toolUseId: p.toolCallId,
  });
  if (ctx.signal.aborted) return { outcome: { outcome: "cancelled" } };
  if (isAllowed(decision)) return { outcome: { outcome: "accepted" } };
  return { outcome: { outcome: "rejected", ...(decision.action === "deny" && decision.message ? { reason: decision.message } : {}) } };
}

/** Cursor の独自の頼みに答える（知らない頼みは undefined = 断る） */
export function cursorExtension(method: string, params: unknown, ctx: ApprovalContext): Promise<unknown> | undefined {
  if (method === "cursor/ask_question") return askQuestion(ctx, params as AskQuestionRequest);
  if (method === "cursor/create_plan") return createPlan(ctx, params as CreatePlanRequest);
  return undefined;
}

/** Cursor の独自の知らせ（cursor/update_todos）を受け取る（session/load の流し直し中・別セッション・サブエージェントの分は捨てる） */
export function cursorNotification(method: string, params: unknown, ctx: AcpNotificationContext): void {
  if (method !== "cursor/update_todos" || ctx.loading || !ctx.sessionId) return;
  const p = asRecord(params);
  if (typeof p.sessionId === "string" && p.sessionId !== ctx.sessionId) return;
  if (!Array.isArray(p.todos)) return;
  const merge = Boolean(p.merge);
  const items = p.todos.map((raw) => {
    const t = asRecord(raw);
    const hasStatus = t.status !== undefined && t.status !== null && t.status !== "";
    return {
      id: typeof t.id === "string" && t.id ? t.id : null,
      content: String(t.content ?? ""),
      ...(!merge || hasStatus ? { status: todoStatusOf(t.status) } : {}),
    };
  });
  const toolCallId = typeof p.toolCallId === "string" && p.toolCallId ? p.toolCallId : undefined;
  ctx.emitTodos({ session_id: ctx.sessionId, items, merge }, toolCallId);
}
