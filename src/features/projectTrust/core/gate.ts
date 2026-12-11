// 実行の門（chat が新しい作業を始める直前と、新しいチャットの最初の依頼の前に呼ぶ）: 作業場所を読み直し、信頼・覚えた MCP・チャットの AI から、
// 始めさせない理由を決める（帯と同じ決まり startHoldOf。1 つずつ止められる AI の増えた MCP は、止めて始めるので理由にしない）
import { isUserProject } from "@shared/projects/kinds";
import { awaitsAnswer, startHoldOf } from "@shared/projectTrust/found";
import { holdReason } from "@shared/projectTrust/banner";
import { PROVIDERS, providerCan } from "@shared/ai/providers";
import type { Project } from "@shared/projects/types";
import { workdirOf, type ChatTrustGate } from "@/features/chat/core/index";
import type { TrustService } from "./service";

export function trustGate(service: TrustService, projectOf: (id: number) => Project | undefined): ChatTrustGate {
  return {
    holdOf(chat) {
      // 共通は Kickoff が用意する作業フォルダで動くので、信頼で止めない
      const project = projectOf(chat.project_id);
      if (!project || !isUserProject(project)) return null;
      const trust = service.get(project.id);
      const found = service.foundIn(project, workdirOf(chat, project));
      const hold = startHoldOf({ trust: trust.trust, found, decisions: trust.mcps, provider: chat.provider, stopsEach: providerCan(chat.provider, "mcp_stop_each") });
      return hold ? { message: holdReason(hold, PROVIDERS[chat.provider].label), awaits: awaitsAnswer(hold) } : null;
    },
  };
}
