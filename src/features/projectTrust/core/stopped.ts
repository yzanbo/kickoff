// 作業を始めるときに止めた MCP（チャットごとに、いまか最後の作業の分）。帯の「止めて始めました」と、使うと答えたときに作業の途中で起動するのに使う。
// コアのプロセスの中だけで覚える（起動し直したら空になり、帯は「増えました」に戻る）
import { mcpKey } from "@shared/projectTrust/found";
import type { McpRef } from "@shared/projectTrust/contract";
import type { Notify } from "@/foundation/core/db/common";

export type StoppedMemory = ReturnType<typeof stoppedMemory>;

const sameRefs = (a: readonly McpRef[], b: readonly McpRef[]): boolean => a.length === b.length && a.every((m, i) => mcpKey(m) === mcpKey(b[i]!));

/** 変わったら chat_mcps_stopped でそのチャットの分を丸ごと知らせる */
export function stoppedMemory(publish: Notify) {
  const byChat = new Map<number, { projectId: number; mcps: McpRef[] }>();
  const set = (chatId: number, projectId: number, mcps: McpRef[]) => {
    const before = byChat.get(chatId)?.mcps ?? [];
    if (mcps.length > 0) byChat.set(chatId, { projectId, mcps });
    else byChat.delete(chatId);
    if (!sameRefs(before, mcps)) publish({ type: "chat_mcps_stopped", chat_id: chatId, mcps });
  };
  return {
    of: (chatId: number): McpRef[] => byChat.get(chatId)?.mcps ?? [],
    /** 作業を始めるとき（止めるものがなければ空にする） */
    set,
    /** 使うと答えた MCP（used: mcpKey）を、そのプロジェクトの作業中のチャットで起動する（start が起動を頼めたチャットの分だけ外す） */
    startUsed(projectId: number, used: ReadonlySet<string>, start: (chatId: number, mcps: McpRef[]) => boolean) {
      for (const [chatId, entry] of [...byChat]) {
        if (entry.projectId !== projectId) continue;
        const now = entry.mcps.filter((m) => used.has(mcpKey(m)));
        if (now.length > 0 && start(chatId, now)) set(chatId, projectId, entry.mcps.filter((m) => !used.has(mcpKey(m))));
      }
    },
    /** チャットを消したとき */
    forget: (chatId: number) => void byChat.delete(chatId),
  };
}
