// プロジェクトの信頼と、作業場所で見つけた AI の設定の店
import type { TrustRequest } from "@shared/projectTrust/confirm";
import type { ChatMcps, McpRef } from "@shared/projectTrust/contract";
import type { FoundConfig, ProjectTrust } from "@shared/projectTrust/types";
import { createKeyedStore } from "@/foundation/ui/store/keyedStore";
import { projectTrustApi } from "./api";

/** プロジェクトの信頼と覚えた MCP の答え（コアの DB に覚え、変わったら知らせ project_trust で丸ごと入れ替える） */
export const projectTrustStore = createKeyedStore<number, ProjectTrust>({
  load: (projectId) => projectTrustApi("GET /api/projects/:projectId/trust", { params: { projectId } }),
  reduce: { project_trust: (data, event, key) => (event.trust.project_id === key ? event.trust : data) },
  dropOn: { project_deleted: (event) => event.id },
});

/** 作業場所の鍵（プロジェクトとワークツリー。本体は空） */
export const placeKey = (projectId: number, worktree: string | null): string => `${projectId}\u0000${worktree ?? ""}`;

function placeOfKey(key: string): { projectId: number; worktree: string | null } {
  const [id, worktree] = key.split("\u0000");
  return { projectId: Number(id), worktree: worktree || null };
}

/**
 * 作業場所で見つけた AI の設定（git pull・ブランチの切り替え・AI の作業で変わるので、使い始めるたび・ウィンドウに戻るたび・
 * その作業場所のチャットの作業が終わるたびに読み直す。読むのはコアで、設定ファイルを読むだけ）
 */
export const foundStore = createKeyedStore<string, FoundConfig>({
  load: (key) => {
    const { projectId, worktree } = placeOfKey(key);
    return projectTrustApi("GET /api/projects/:projectId/trust/found", { params: { projectId }, query: { worktree: worktree ?? undefined } });
  },
  maxAge: 0,
  refreshOnFocus: "always",
  reloadOn: { chat: (event, key) => event.chat.status !== "running" && key === placeKey(event.chat.project_id, event.chat.worktree_path) },
});

/**
 * チャットの作業の MCP の様子（止めて始めたもの = 信頼の確かめの「止めて始めました」・AI が知らせた様子 = MCP のピル。変わったら知らせ chat_mcps で入れ替える）。
 * 読むのはチャットの信頼のルートで、開いたときにコアが作業場所を読み直し、始められるようになった送信待ちも送る
 */
export const chatMcpsStore = createKeyedStore<number, ChatMcps>({
  load: async (chatId) => {
    const { stopped, servers } = await projectTrustApi("GET /api/chats/:chatId/trust", { params: { chatId } });
    return { stopped, servers };
  },
  reduce: { chat_mcps: (data, event, key) => (event.chat_id === key ? { stopped: event.stopped, servers: event.servers } : data) },
  dropOn: { chat_deleted: (event) => event.id },
});

/** 信頼の確かめのボタンで決めたことをコアに送り、届いた信頼を店に入れる */
export async function sendTrust(projectId: number, request: TrustRequest): Promise<void> {
  const params = { projectId };
  const next =
    request.kind === "decide"
      ? await projectTrustApi("PUT /api/projects/:projectId/trust", { params, body: request.body })
      : await projectTrustApi("POST /api/projects/:projectId/trust/mcps", { params, body: { answers: request.answers } });
  projectTrustStore.set(projectId, next);
}

/** 覚えた MCP の答えを忘れ、届いた信頼を店に入れる（まだ作業場所にあれば、次にチャットを開いたときにまた聞く） */
export async function forgetMcps(projectId: number, mcps: McpRef[]): Promise<void> {
  projectTrustStore.set(projectId, await projectTrustApi("POST /api/projects/:projectId/trust/mcps/forget", { params: { projectId }, body: { mcps } }));
}
