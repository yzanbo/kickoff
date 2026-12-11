// プロジェクトの信頼の取り決め（ルートは src/features/projectTrust/core/routes.ts）。帯で答えるものはスマホにも開く
import { route, type Contract, type WorkdirQuery } from "@shared/foundation/contract";
import type { FoundConfig, McpAnswer, McpDecision, ProjectTrust, TrustState } from "./types";

/** 覚える MCP（設定ファイルと名前） */
export type McpRef = Pick<McpDecision, "file" | "name">;

/**
 * チャットの帯に要るもの（プロジェクトの信頼と、チャットの作業場所で見つけたもの。共通のチャットは何も見つけない）。
 * stopped: このチャットのいまか最後の作業が、止めて始めた MCP（まだ答えていない・使わないにしたもの。途中で起動したものは除く。コアを起動し直したら空）
 */
export interface ChatTrust {
  trust: ProjectTrust;
  found: FoundConfig;
  stopped: McpRef[];
}

/** 信頼を決める本文（mcps: 帯に並べて見せた MCP。信頼したら使うと覚える） */
export interface TrustBody {
  trust: TrustState;
  mcps: McpRef[];
}

/** 覚える MCP の数の上限（1 回の本文で） */
export const TRUST_MCPS_MAX = 200;

export const projectTrustContract = {
  /** プロジェクトの信頼と覚えた MCP の答え（未確認は trust が null） */
  "GET /api/projects/:projectId/trust": route<never, ProjectTrust>({ access: "device" }),
  /** 作業場所で見つけたもの（?worktree= の作業場所。設定の画面の一覧） */
  "GET /api/projects/:projectId/trust/found": route<never, FoundConfig, WorkdirQuery>({ workdir: true }),
  /** チャットの帯に要るもの */
  "GET /api/chats/:chatId/trust": route<never, ChatTrust>({ access: "device" }),
  /** 信頼する・信頼しない・信頼を取り消す（取り消すと信頼していないになる。共通のプロジェクトは 400） */
  "PUT /api/projects/:projectId/trust": route<TrustBody, ProjectTrust>({ access: "device" }),
  /** 増えた MCP に答える（前の答えは置き換える） */
  "POST /api/projects/:projectId/trust/mcps": route<{ answers: (McpRef & { answer: McpAnswer })[] }, ProjectTrust>({ access: "device" }),
  /** 覚えた MCP の答えを忘れる（まだあれば、次にまた聞く） */
  "POST /api/projects/:projectId/trust/mcps/forget": route<{ mcps: McpRef[] }, ProjectTrust>(),
} as const satisfies Contract;
