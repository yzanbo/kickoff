// 作業場所の .mcp.json の MCP サーバー（Claude Code がリポジトリから読む設定）を止める・途中で起動する（ProviderTurnParams.stoppedMcps・TurnControl.startMcps）。
// 止めるのは設定の disabledMcpjsonServers（リポジトリの設定の同じ欄とは足し合わさる）。止めて始めたものは名前を出し直しても戻らないので、
// 途中で起動するときは同じ設定を setMcpServers で渡す（前に渡した名前を省くと止めるので、毎回それまでの分も一緒に渡す）
import fs from "node:fs";
import path from "node:path";
import type { McpServerConfig, Query } from "./wire";
import type { ProjectMcpRef } from "@/features/ai/core/providers/types";

/** Claude Code が読むリポジトリの MCP サーバーの設定ファイル（作業場所からの相対パス） */
export const CLAUDE_PROJECT_MCP = ".mcp.json";

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** 止める MCP のうち .mcp.json のものの名前（設定の disabledMcpjsonServers に渡す） */
export const mcpjsonNames = (mcps: readonly ProjectMcpRef[] = []): string[] => [...new Set(mcps.filter((m) => m.file === CLAUDE_PROJECT_MCP).map((m) => m.name))];

/** 文の中の ${VAR}・${VAR:-既定} を開く（Claude Code が .mcp.json を読むときと同じ。ない変数で既定もなければそのまま残す） */
export function expandVars(text: string, env: Readonly<Record<string, string | undefined>>): string {
  return text.replace(/\$\{([A-Za-z_][A-Za-z0-9_]*)(?::-([^}]*))?\}/g, (whole, name: string, fallback: string | undefined) => env[name] ?? fallback ?? whole);
}

const expandDeep = (v: unknown, env: Readonly<Record<string, string | undefined>>): unknown => {
  if (typeof v === "string") return expandVars(v, env);
  if (Array.isArray(v)) return v.map((x) => expandDeep(x, env));
  return isRecord(v) ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, expandDeep(x, env)])) : v;
};

/** .mcp.json から、その名前の MCP サーバーの設定を読む（変数は Claude Code に渡す環境で開く。読めない・ない名前は外す） */
export function readMcpjsonServers(cwd: string, names: readonly string[], env: Readonly<Record<string, string | undefined>>): Record<string, McpServerConfig> {
  let servers: unknown;
  try {
    servers = (JSON.parse(fs.readFileSync(path.join(cwd, CLAUDE_PROJECT_MCP), "utf8")) as { mcpServers?: unknown }).mcpServers;
  } catch {
    return {};
  }
  if (!isRecord(servers)) return {};
  const table = servers;
  // 設定の形を確かめるのは Claude Code（違えば起動の失敗として MCP の状態に出る）
  return Object.fromEntries(names.flatMap((name) => (isRecord(table[name]) ? [[name, expandDeep(table[name], env) as McpServerConfig]] : [])));
}

/**
 * 止めて始めた MCP を作業の途中で起動する関数（それまでに起動したものを覚え、毎回まとめて渡す。つながるのは待たない）。
 * changed: 起動を頼んだとき・頼みが終わったとき（MCP の様子を読み直す。Claude Code は 1 つずつ接続を最大 30 秒待ってから答える）
 */
export function mcpStarter(q: Pick<Query, "setMcpServers">, cwd: string, env: Readonly<Record<string, string | undefined>>, changed: () => void = () => {}): (mcps: ProjectMcpRef[]) => void {
  const started: Record<string, McpServerConfig> = {};
  return (mcps) => {
    const found = readMcpjsonServers(cwd, mcpjsonNames(mcps), env);
    if (Object.keys(found).length === 0) return;
    Object.assign(started, found);
    void q
      .setMcpServers({ ...started })
      .catch((e: unknown) => console.warn(`[claude] 止めて始めた MCP を起動できませんでした: ${e instanceof Error ? e.message : String(e)}`))
      .finally(changed);
    changed();
  };
}
