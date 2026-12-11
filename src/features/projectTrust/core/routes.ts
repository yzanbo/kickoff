// プロジェクトの信頼のルート（取り決めは @shared/projectTrust/contract.ts）
import { z } from "zod";
import { projectTrustContract, TRUST_MCPS_MAX } from "@shared/projectTrust/contract";
import { MCP_ANSWERS, TRUST_STATES } from "@shared/projectTrust/types";
import type { Chat } from "@shared/chat/types";
import type { Project } from "@shared/projects/types";
import { Conflict } from "@/foundation/core/errors";
import { implement, type Param } from "@/foundation/core/http/implement";
import { workdirQuery } from "@/foundation/core/http/zodParts";
import type { TrustService } from "./service";

/** 覚える MCP（設定ファイルは作業場所からの相対パス） */
const mcpRef = { file: z.string().min(1).max(1000), name: z.string().min(1).max(500) };

/** 作業していない・途中でつなぎ直せない AI のチャットで、つなぎ直しを頼まれたとき */
const NOT_RECONNECTABLE = "作業中でないか、この AI は作業の途中で MCP サーバーをつなぎ直せません。次に送ったときに、もう一度つなぎます";

/** reconnect: 作業中のチャットの AI に、MCP サーバーのつなぎ直しを頼む（頼めたら true） */
export function trustRoutes(d: { service: TrustService; reconnect: (chatId: number, name: string) => boolean; projectParam: Param<Project>; chatParam: Param<Chat> }) {
  const { service } = d;
  return implement(projectTrustContract, {
    context: { projectId: d.projectParam, chatId: d.chatParam },
    "GET /api/projects/:projectId/trust": { run: ({ projectId: project }) => service.get(project.id) },
    "GET /api/projects/:projectId/trust/found": { query: workdirQuery, run: ({ projectId: project, workdir }) => service.foundIn(project, workdir) },
    "GET /api/chats/:chatId/trust": { run: ({ chatId: chat }) => service.chatTrust(chat) },
    "PUT /api/projects/:projectId/trust": {
      body: z.object({ trust: z.enum(TRUST_STATES), mcps: z.array(z.object(mcpRef)).max(TRUST_MCPS_MAX) }),
      run: ({ projectId: project, body }) => service.decide(project, body),
    },
    "POST /api/projects/:projectId/trust/mcps": {
      body: z.object({ answers: z.array(z.object({ ...mcpRef, answer: z.enum(MCP_ANSWERS) })).min(1).max(TRUST_MCPS_MAX) }),
      run: ({ projectId: project, body }) => service.answer(project, body.answers),
    },
    "POST /api/projects/:projectId/trust/mcps/forget": {
      body: z.object({ mcps: z.array(z.object(mcpRef)).min(1).max(TRUST_MCPS_MAX) }),
      run: ({ projectId: project, body }) => service.forget(project, body.mcps),
    },
    "POST /api/chats/:chatId/trust/mcps/reconnect": {
      body: z.object({ name: mcpRef.name }),
      run: ({ chatId: chat, body }) => {
        if (!d.reconnect(chat.id, body.name)) throw new Conflict(NOT_RECONNECTABLE);
        return { ok: true as const };
      },
    },
  });
}
