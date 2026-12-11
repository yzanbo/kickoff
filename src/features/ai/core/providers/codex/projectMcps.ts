// 作業場所の .codex/config.toml の MCP サーバーを、この実行では起動させない（ProviderTurnParams.stoppedMcps）ための表を読む。
// スレッドの上書きで mcp_servers.<名前>.enabled = false だけを渡すと、Codex は上書きの層だけで表を確かめて「invalid transport」にし、
// MCP の状態の一覧と読み直しが失敗する。そこでリポジトリの表を写して止める（config.ts の stoppedMcpOverrides）
import fs from "node:fs";
import path from "node:path";
import { parse } from "smol-toml";
import type { ProjectMcpRef } from "@/features/ai/core/providers/types";
import type { JsonValue } from "./protocol";

/** Codex が読むリポジトリの設定ファイル（作業場所からの相対パス） */
export const CODEX_PROJECT_CONFIG = ".codex/config.toml";

/**
 * Codex が受け付ける MCP サーバーの名前（ほかの名前はもともと起動しない。上書きのキーは「.」で区切るので、
 * 受け付けない名前を渡すと別の表を指してしまう）
 */
const SERVER_NAME = /^[a-zA-Z0-9_-]+$/;

/** 読む設定ファイルの大きさの上限（バイト。超えたら写さない = Codex も読めない大きさの設定は想定しない） */
const FILE_MAX = 1024 * 1024;

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** TOML の値を JSON の値にする（日時は文字に、大きな整数は数に） */
const toJson = (v: unknown): JsonValue => JSON.parse(JSON.stringify(v, (_, x: unknown) => (typeof x === "bigint" ? Number(x) : x))) as JsonValue;

/** 止める MCP の、リポジトリの設定の表（名前ごと。読めない・ない名前・受け付けない名前は外す） */
export function stoppedServerTables(cwd: string, stopped: readonly ProjectMcpRef[] = []): Record<string, Record<string, JsonValue>> {
  const names = [...new Set(stopped.filter((m) => m.file === CODEX_PROJECT_CONFIG && SERVER_NAME.test(m.name)).map((m) => m.name))];
  if (names.length === 0) return {};
  let servers: unknown;
  try {
    const file = path.join(cwd, CODEX_PROJECT_CONFIG);
    if (fs.statSync(file).size > FILE_MAX) return {};
    servers = (parse(fs.readFileSync(file, "utf8")) as { mcp_servers?: unknown }).mcp_servers;
  } catch {
    return {};
  }
  if (!isRecord(servers)) return {};
  const table = servers;
  return Object.fromEntries(names.flatMap((name) => (isRecord(table[name]) ? [[name, toJson(table[name]) as Record<string, JsonValue>]] : [])));
}
