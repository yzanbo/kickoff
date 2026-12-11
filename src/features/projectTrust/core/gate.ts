// 実行の門（chat が新しい作業を始める直前と、新しいチャットの最初の依頼の前に呼ぶ）: 作業場所を読み直し、信頼・覚えた MCP・チャットの AI から、
// 始めさせない理由を決める（帯と同じ決まり startHoldOf。1 つずつ止められる AI の増えた MCP は、止めて始めるので理由にしない）。
// / のコマンドを聞くときの作業場所の扱いも同じ決まりで決める（始めさせない作業場所では、AI の CLI に設定を読ませない）
import { isUserProject } from "@shared/projects/kinds";
import { awaitsAnswer, startHoldOf, stoppedMcpsOf, type TrustInput } from "@shared/projectTrust/found";
import { holdReason } from "@shared/projectTrust/banner";
import type { McpRef } from "@shared/projectTrust/contract";
import { PROVIDERS, providerCan } from "@shared/ai/providers";
import type { Project } from "@shared/projects/types";
import type { ProviderId } from "@shared/settings/types";
import type { CommandsScopeOf } from "@/features/ai/core/index";
import { workdirOf, type ChatTrustGate } from "@/features/chat/core/index";
import type { TrustService } from "./service";

/** 作業を始めるかの答え（hold: 始めさせない理由。null なら始めてよく、stopped の MCP を止めて始める） */
export interface TrustCheck {
  hold: ReturnType<ChatTrustGate["holdOf"]>;
  stopped: McpRef[];
}

/** その作業場所でその AI を始めるかを、作業場所を読み直して答える（チャットの門・最後の守り・/ のコマンドの扱いが同じものを使う） */
export type PlaceChecker = (project: Project, workdir: string, provider: ProviderId) => TrustCheck;

export type TrustChecker = (chat: Parameters<ChatTrustGate["holdOf"]>[0]) => TrustCheck;

export function placeChecker(service: TrustService): PlaceChecker {
  return (project, workdir, provider) => {
    // 共通は Kickoff が用意する作業フォルダで動くので、信頼で止めない
    if (!isUserProject(project)) return { hold: null, stopped: [] };
    const trust = service.get(project.id);
    const input: TrustInput = { trust: trust.trust, found: service.foundIn(project, workdir), decisions: trust.mcps, provider, stopsEach: providerCan(provider, "mcp_stop_each") };
    const hold = startHoldOf(input);
    if (hold) return { hold: { message: holdReason(hold, PROVIDERS[provider].label), awaits: awaitsAnswer(hold) }, stopped: [] };
    return { hold: null, stopped: stoppedMcpsOf(input).map(({ file, name }) => ({ file, name })) };
  };
}

/** チャットの作業場所で答える */
export function trustChecker(check: PlaceChecker, projectOf: (id: number) => Project | undefined): TrustChecker {
  return (chat) => {
    const project = projectOf(chat.project_id);
    return project ? check(project, workdirOf(chat, project), chat.provider) : { hold: null, stopped: [] };
  };
}

/** chat の実行の門（始めさせない理由だけを渡す） */
export const trustGate = (check: TrustChecker): ChatTrustGate => ({ holdOf: (chat) => check(chat).hold });

/** / のコマンドを聞くときの作業場所の扱い（始めさせない作業場所では設定を読まない。始めてよければ、実行と同じ MCP を止める） */
export const commandsScope =
  (check: PlaceChecker): CommandsScopeOf =>
  (project, workdir, provider) => {
    const { hold, stopped } = check(project, workdir, provider);
    return hold ? { workplace: false, stoppedMcps: [] } : { workplace: true, stoppedMcps: stopped };
  };
