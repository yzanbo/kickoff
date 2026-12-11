// 実行の門（chat が新しい作業を始める直前と、新しいチャットの最初の依頼の前に呼ぶ）: 作業場所を読み直し、信頼・覚えた MCP・チャットの AI から、
// 始めさせない理由を決める（帯と同じ決まり startHoldOf。1 つずつ止められる AI の増えた MCP は、止めて始めるので理由にしない）
import { isUserProject } from "@shared/projects/kinds";
import { awaitsAnswer, startHoldOf, stoppedMcpsOf, type TrustInput } from "@shared/projectTrust/found";
import { holdReason } from "@shared/projectTrust/banner";
import type { McpRef } from "@shared/projectTrust/contract";
import { PROVIDERS, providerCan } from "@shared/ai/providers";
import type { Project } from "@shared/projects/types";
import { workdirOf, type ChatTrustGate } from "@/features/chat/core/index";
import type { TrustService } from "./service";

/** 作業を始めるかの答え（hold: 始めさせない理由。null なら始めてよく、stopped の MCP を止めて始める） */
export interface TrustCheck {
  hold: ReturnType<ChatTrustGate["holdOf"]>;
  stopped: McpRef[];
}

export type TrustChecker = (chat: Parameters<ChatTrustGate["holdOf"]>[0]) => TrustCheck;

/** 作業場所を読み直して答える（門と最後の守りが同じものを使う） */
export function trustChecker(service: TrustService, projectOf: (id: number) => Project | undefined): TrustChecker {
  return (chat) => {
    // 共通は Kickoff が用意する作業フォルダで動くので、信頼で止めない
    const project = projectOf(chat.project_id);
    if (!project || !isUserProject(project)) return { hold: null, stopped: [] };
    const trust = service.get(project.id);
    const input: TrustInput = { trust: trust.trust, found: service.foundIn(project, workdirOf(chat, project)), decisions: trust.mcps, provider: chat.provider, stopsEach: providerCan(chat.provider, "mcp_stop_each") };
    const hold = startHoldOf(input);
    if (hold) return { hold: { message: holdReason(hold, PROVIDERS[chat.provider].label), awaits: awaitsAnswer(hold) }, stopped: [] };
    return { hold: null, stopped: stoppedMcpsOf(input).map(({ file, name }) => ({ file, name })) };
  };
}

/** chat の実行の門（始めさせない理由だけを渡す） */
export const trustGate = (check: TrustChecker): ChatTrustGate => ({ holdOf: (chat) => check(chat).hold });
