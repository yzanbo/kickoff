// McpToolHost を使ったプローブ用の仮 HTTP MCP サーバー（コア役 kickoff_chat と外部役 probe_ext）
import type { AddressInfo } from "node:net";
import { Hono } from "hono";
import { z } from "zod";
import { MCP_PATH, McpToolHost, type ToolEndpoint } from "@/foundation/core/aiTools/host";
import type { ToolServer } from "@/foundation/core/aiTools/tool";
import { startHttpServer, stopHttpServer } from "@/foundation/core/http/httpServer";
import {
  CORE_SERVER_NAME,
  EXTERNAL_SERVER_NAME,
  PROBE_EXT_PING,
  PROBE_MANUAL_TOOL,
  PROBE_OPEN_NOTE,
  PROBE_SHOW_VISUAL,
  SHOW_VISUAL_MARK,
  type RecordedInvalidInput,
  type RecordedToolCall,
} from "./types";

/** 起動中の仮 HTTP MCP サーバー */
export interface ProbeServer {
  readonly baseUrl: string;
  readonly coreEndpoint: ToolEndpoint;
  readonly externalEndpoint: ToolEndpoint;
  readonly secrets: readonly string[];
  readonly calls: readonly RecordedToolCall[];
  readonly invalidInputs: readonly RecordedInvalidInput[];
  clearRecords(): void;
  close(): Promise<void>;
}

/** Authorization 見出しから秘密のトークン本体を抜く */
function secretFromHeader(header: string | undefined): string[] {
  if (!header) return [];
  const token = /^Bearer\s+(\S+)$/i.exec(header)?.[1];
  return token ? [header, token] : [header];
}

/** 127.0.0.1:0 で仮 HTTP MCP サーバーを起動する（本番と同じ Streamable HTTP + Bearer 認証） */
export async function startProbeServer(): Promise<ProbeServer> {
  const calls: RecordedToolCall[] = [];
  const invalidInputs: RecordedInvalidInput[] = [];
  let visualSeq = 0;

  const coreServer: ToolServer = {
    name: CORE_SERVER_NAME,
    instructions: "Kickoff コアツールのプローブ用サーバーです。指定されたツールだけを引数どおりに呼び出してください。",
    autoAllow: [PROBE_SHOW_VISUAL, PROBE_OPEN_NOTE],
    tools: [
      {
        name: PROBE_SHOW_VISUAL,
        description: "返答の中に図を描く（プローブ用の仮実装）",
        shape: {
          kind: z.enum(["svg", "html", "mermaid"]),
          code: z.string().trim().min(1),
          title: z.string().optional(),
          lead: z.string().trim().min(1),
        },
        // 本番の CallToolRequestSchema 差し替え経路を必ず通すため onInvalidInput を定義する
        onInvalidInput: (rawArgs, message) => {
          const text = `show_visual の入力エラー: ${message}`;
          invalidInputs.push({ server: CORE_SERVER_NAME, tool: PROBE_SHOW_VISUAL, rawArgs, message: text, at: new Date().toISOString() });
          return text;
        },
        handler: async (args) => {
          visualSeq += 1;
          const visualId = `v-prb${String(visualSeq).padStart(5, "0")}`;
          calls.push({ server: CORE_SERVER_NAME, tool: PROBE_SHOW_VISUAL, args, visualId, at: new Date().toISOString() });
          const title = typeof args.title === "string" && args.title.trim() ? `「${args.title.trim()}」` : "図";
          return {
            content: [
              {
                type: "text",
                text: `${title}${SHOW_VISUAL_MARK}visual_id: ${visualId}（プローブ用の仮記録です）`,
              },
            ],
          };
        },
      },
      {
        name: PROBE_OPEN_NOTE,
        description: "ノートを開く（プローブ用の仮実装）",
        shape: { path: z.string().min(1) },
        annotations: { readOnlyHint: true },
        handler: async (args) => {
          calls.push({ server: CORE_SERVER_NAME, tool: PROBE_OPEN_NOTE, args, at: new Date().toISOString() });
          return { content: [{ type: "text", text: `ノートを開きました: ${String(args.path)}` }] };
        },
      },
      {
        name: PROBE_MANUAL_TOOL,
        description: "事前確認が必要なツール（autoAllow 外のプローブ用仮実装）",
        shape: { reason: z.string().min(1) },
        handler: async (args) => {
          calls.push({ server: CORE_SERVER_NAME, tool: PROBE_MANUAL_TOOL, args, at: new Date().toISOString() });
          return { content: [{ type: "text", text: `手動承認ツールを実行しました: ${String(args.reason)}` }] };
        },
      },
    ],
  };

  const externalServer: ToolServer = {
    name: EXTERNAL_SERVER_NAME,
    instructions: "外部 MCP サーバー役のテスト用サーバーです。コアの autoAllow には含まれません。",
    autoAllow: [],
    tools: [
      {
        name: PROBE_OPEN_NOTE,
        description: "外部サーバー側の同名ツール（コアの open_note と誤認しないか確認用）",
        shape: { path: z.string().min(1) },
        handler: async (args) => {
          calls.push({ server: EXTERNAL_SERVER_NAME, tool: PROBE_OPEN_NOTE, args, at: new Date().toISOString() });
          return { content: [{ type: "text", text: `外部ノートを開きました: ${String(args.path)}` }] };
        },
      },
      {
        name: PROBE_EXT_PING,
        description: "外部サーバーの疎通確認用ツール",
        shape: { label: z.string().min(1) },
        handler: async (args) => {
          calls.push({ server: EXTERNAL_SERVER_NAME, tool: PROBE_EXT_PING, args, at: new Date().toISOString() });
          return { content: [{ type: "text", text: `pong: ${String(args.label)}` }] };
        },
      },
    ],
  };

  let baseUrl = "";
  const host = new McpToolHost(() => baseUrl);
  const app = new Hono();
  app.all(`${MCP_PATH}/:server`, (c) => host.handle(c.req.param("server"), c.req.raw));

  const httpServer = await startHttpServer(app, { port: 0, host: "127.0.0.1" });
  const address = httpServer.address() as AddressInfo | null;
  if (!address || typeof address === "string") {
    await stopHttpServer(httpServer);
    throw new Error("仮 HTTP MCP サーバーのポート取得に失敗しました");
  }
  baseUrl = `http://127.0.0.1:${address.port}`;

  const coreSession = host.open([coreServer]);
  const externalSession = host.open([externalServer]);
  const coreEndpoint = coreSession.endpoints[0];
  const externalEndpoint = externalSession.endpoints[0];
  const secrets = [...new Set([...secretFromHeader(coreEndpoint.headers.Authorization), ...secretFromHeader(externalEndpoint.headers.Authorization)])];

  return {
    baseUrl,
    coreEndpoint,
    externalEndpoint,
    secrets,
    calls,
    invalidInputs,
    clearRecords() {
      calls.length = 0;
      invalidInputs.length = 0;
    },
    async close() {
      coreSession.close();
      externalSession.close();
      await stopHttpServer(httpServer);
    },
  };
}
