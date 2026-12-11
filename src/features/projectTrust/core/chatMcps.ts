// チャットの作業の MCP の様子（チャットごとに、いまか最後の作業の分）: 作業を始めるときに止めた MCP（信頼の確かめの「止めて始めました」・使うと答えたときに途中で起動する）と、
// AI が知らせた MCP サーバーの様子（入力欄の上のピル）。コアのプロセスの中だけで覚える（起動し直したら空になり、信頼の確かめは「増えました」に戻り、ピルは名前だけになる）
import type { McpServerStatus } from "@shared/ai/mcpStatus";
import { mcpKey } from "@shared/projectTrust/found";
import type { ChatMcps, McpRef } from "@shared/projectTrust/contract";
import type { Notify } from "@/foundation/core/db/common";

export type ChatMcpsMemory = ReturnType<typeof chatMcpsMemory>;

const empty = (): ChatMcps => ({ stopped: [], servers: null });
const sameRefs = (a: readonly McpRef[], b: readonly McpRef[]): boolean => a.length === b.length && a.every((m, i) => mcpKey(m) === mcpKey(b[i]!));
const same = (a: ChatMcps, b: ChatMcps): boolean => sameRefs(a.stopped, b.stopped) && JSON.stringify(a.servers) === JSON.stringify(b.servers);

/** 変わったら chat_mcps でそのチャットの分を丸ごと知らせる */
export function chatMcpsMemory(publish: Notify) {
  const byChat = new Map<number, ChatMcps & { projectId: number }>();
  const update = (chatId: number, projectId: number, patch: Partial<ChatMcps>) => {
    const before = byChat.get(chatId) ?? { ...empty(), projectId };
    const next = { ...before, ...patch, projectId };
    if (next.stopped.length === 0 && next.servers === null) byChat.delete(chatId);
    else byChat.set(chatId, next);
    if (!same(before, next)) publish({ type: "chat_mcps", chat_id: chatId, stopped: next.stopped, servers: next.servers });
  };
  return {
    of: (chatId: number): ChatMcps => {
      const entry = byChat.get(chatId);
      return entry ? { stopped: entry.stopped, servers: entry.servers } : empty();
    },
    /** 作業を始めるとき（止めるもの。前の作業で AI が知らせた様子は消し、この作業の知らせを待つ） */
    started: (chatId: number, projectId: number, stopped: McpRef[]) => update(chatId, projectId, { stopped, servers: null }),
    /** AI が MCP サーバーの様子を知らせた（丸ごと） */
    status: (chatId: number, projectId: number, servers: McpServerStatus[]) => update(chatId, projectId, { servers }),
    /** 使うと答えた MCP（used: mcpKey）を、そのプロジェクトの作業中のチャットで起動する（start が起動を頼めたチャットの分だけ、止めたものから外す） */
    startUsed(projectId: number, used: ReadonlySet<string>, start: (chatId: number, mcps: McpRef[]) => boolean) {
      for (const [chatId, entry] of [...byChat]) {
        if (entry.projectId !== projectId) continue;
        const now = entry.stopped.filter((m) => used.has(mcpKey(m)));
        if (now.length > 0 && start(chatId, now)) update(chatId, projectId, { stopped: entry.stopped.filter((m) => !used.has(mcpKey(m))) });
      }
    },
    /** チャットを消したとき */
    forget: (chatId: number) => void byChat.delete(chatId),
  };
}
