// プロジェクトの信頼の型の値（テストからだけ使う）
import type { FoundConfig, FoundMcp, McpDecision } from "./types";

/** 見つけたものの空の値に、渡した項目を重ねる */
export const foundConfig = (patch: Partial<FoundConfig> = {}): FoundConfig => ({ places: [], hooks: [], mcps: [], plugins: [], files: [], more_files: false, unreadable: [], ...patch });

/** Claude の .mcp.json の MCP（名前だけ変える） */
export const claudeMcp = (name: string, patch: Partial<FoundMcp> = {}): FoundMcp => ({ file: ".mcp.json", provider: "claude", name, command: `node ${name}.mjs`, ...patch });

/** 覚えた答え */
export const decision = (mcp: Pick<FoundMcp, "file" | "name">, answer: McpDecision["answer"] = "use"): McpDecision => ({ file: mcp.file, name: mcp.name, answer, decided_at: "2026-01-01T00:00:00.000Z" });
