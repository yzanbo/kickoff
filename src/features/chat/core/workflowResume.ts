// 止まったワークフローの再開: まとめて再開するものを記録から選び、送る直前に、続きから始めるための値を指示の後ろへ添える
import type { AgentProvider } from "@/features/ai/core/index";
import type { ProviderId } from "@shared/settings/types";
import type { WorkflowRunData } from "@shared/ai/workflowRun";
import type { Chat } from "@shared/chat/types";
import { workflowResumeNote } from "@shared/chat/prompts";
import { resumable, resumedAlready, workflowsToResume } from "@shared/chat/workflows";
import type { ChatStoreDeps } from "./stores";
import { workdirOf } from "./workdir";

/** 指示に添える args の長さの上限（超えたら、前の呼び出しと同じものを使うよう頼む） */
const MAX_ARGS = 6000;

interface WorkflowResumeDeps {
  store: Pick<ChatStoreDeps, "chats" | "events" | "projects">;
  providers: Record<ProviderId, AgentProvider>;
}

/** 止まった作業で始まり、続きから再開できるワークフロー（自動の再開・起動時と使用枠の確かめ・再試行でまとめて頼むもの） */
export function stoppedWorkflows(store: Pick<ChatStoreDeps, "chats" | "events">, chatId: number): WorkflowRunData[] {
  const chat = store.chats.get(chatId);
  return chat && store.events.exists(chatId, { type: "workflow" }) ? workflowsToResume(store.events.list(chatId, { types: ["user", "workflow", "result", "error"] }), chat) : [];
}

/**
 * 再開を頼まれたワークフロー（task_id）の、指示に添える文と、実際に頼めたもの。送信待ちで待つ間に、もう再開した・会話が替わった・
 * スクリプトが消えたことがあるので、送る直前に確かめ直す。頼めないものは、理由を添えて知らせてもらう
 */
export async function workflowResume(deps: WorkflowResumeDeps, chatId: number, taskIds: readonly string[]): Promise<{ text: string | null; taskIds: string[] }> {
  const chat = taskIds.length > 0 ? deps.store.chats.get(chatId) : undefined;
  if (!chat) return { text: null, taskIds: [] };
  const runs = deps.store.events.list(chatId, { types: ["workflow"] }).flatMap((e) => (e.type === "workflow" ? [e.data] : []));
  const ready: (Parameters<typeof workflowResumeNote>[0][number] & { taskId: string })[] = [];
  const lost: { name: string; reason: string }[] = [];
  for (const run of runs.filter((r) => taskIds.includes(r.task_id))) {
    const { name, run_id: runId, script } = run;
    if (resumedAlready(run, runs)) lost.push({ name, reason: "もう再開しています" });
    else if (!runId || !script || !resumable(run, runs, chat)) lost.push({ name, reason: "いまの会話からは再開できません" });
    else {
      const scriptPath = await scriptPathOf(deps, chat, run.session_id, script);
      if (scriptPath) ready.push({ taskId: run.task_id, name, runId, scriptPath, args: argsOf(deps.store, chatId, runs.filter((r) => r.run_id === runId)) });
      else lost.push({ name, reason: "スクリプトのファイルが見つかりません" });
    }
  }
  return { text: ready.length + lost.length > 0 ? workflowResumeNote(ready, lost) : null, taskIds: ready.map((w) => w.taskId) };
}

async function scriptPathOf({ store, providers }: WorkflowResumeDeps, chat: Chat, sessionId: string, script: string): Promise<string | null> {
  const project = store.projects.get(chat.project_id);
  return (project && (await providers[chat.provider].sessions?.workflowScript?.(sessionId, workdirOf(chat, project), script))) ?? null;
}

/** 前の呼び出しに渡した args（再開したときの呼び出しでは省かれていることがあるので、同じ Run ID の新しいほうから探す） */
function argsOf(store: Pick<ChatStoreDeps, "events">, chatId: number, sameRun: readonly WorkflowRunData[]): { json: string } | "omitted" | null {
  for (const { tool_use_id } of [...sameRun].reverse()) {
    const json = tool_use_id === null ? null : store.events.workflowArgs(chatId, tool_use_id);
    if (json !== null) return json.length > MAX_ARGS ? "omitted" : { json };
  }
  return null;
}
