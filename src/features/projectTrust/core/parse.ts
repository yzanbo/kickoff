// 作業場所の AI の設定ファイルの読み方（純粋。読んだ値から、動くコマンド・MCP サーバー・プラグインを拾う）。3 つの CLI の形の違いはここで吸収する
import { parse as parseTomlText } from "smol-toml";
import type { FoundHook, FoundMcp, FoundPlugin } from "@shared/projectTrust/types";
import type { ProviderId } from "@shared/settings/types";

/** どの設定ファイルの、どの AI のものか */
export interface FoundAt {
  file: string;
  provider: ProviderId;
}

/** 入れ子を読む深さの上限（壊れた・わざと深い設定で止まらないように） */
const DEPTH_MAX = 16;
/** 1 つの設定ファイルから拾うコマンドの数の上限 */
const COMMANDS_MAX = 200;

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

/** 設定ファイルの文を読む（読めなければ null） */
export function parseConfig(text: string, format: "json" | "toml"): unknown {
  try {
    return format === "json" ? (JSON.parse(text) as unknown) : parseTomlText(text);
  } catch {
    return null;
  }
}

/** 動かすもの（command の文か語の並び・http のフックの URL。なければ null） */
function commandOf(v: Record<string, unknown>): string | null {
  if (typeof v.command === "string") return v.command;
  if (Array.isArray(v.command)) return strings(v.command).join(" ") || null;
  return v.type === "http" && typeof v.url === "string" ? v.url : null;
}

/**
 * 設定の中の、動くコマンドを拾う（フックの形は CLI ごとに少しずつ違う: Claude・Codex は { きっかけ: [{ matcher, hooks: [{ command }] }] }、
 * agy は名前の下にきっかけ）。形を決め打ちせず command を持つ所を全部拾い、きっかけはいちばん近い hooks 以外のキーにする
 * （statusLine などのフックの外のコマンドも拾う）。skip: 拾わない一番上のキー（MCP サーバーの表など）
 */
export function commandsIn(value: unknown, at: FoundAt, skip: readonly string[] = []): FoundHook[] {
  const out: FoundHook[] = [];
  const walk = (v: unknown, keys: string[], matcher: string | null) => {
    if (out.length >= COMMANDS_MAX || keys.length > DEPTH_MAX) return;
    if (Array.isArray(v)) return v.forEach((x) => walk(x, keys, matcher));
    if (!isRecord(v)) return;
    const own = typeof v.matcher === "string" && v.matcher !== "" ? v.matcher : matcher;
    const command = keys.length > 0 ? commandOf(v) : null;
    if (command !== null) {
      out.push({ ...at, event: [...keys].reverse().find((k) => k !== "hooks" && !/^\d+$/.test(k)) ?? keys[0]!, matcher: own, command });
      return;
    }
    for (const [key, child] of Object.entries(v)) {
      if (keys.length === 0 && skip.includes(key)) continue;
      walk(child, [...keys, key], own);
    }
  };
  walk(value, [], null);
  return out;
}

/** Codex の notify（作業が終わるたびに動かすプログラムの語の並び） */
export function codexNotify(config: unknown, at: FoundAt): FoundHook[] {
  const words = isRecord(config) ? strings(config.notify) : [];
  return words.length > 0 ? [{ ...at, event: "notify", matcher: null, command: words.join(" ") }] : [];
}

/** MCP サーバーを起動するもの（コマンドと引数か URL。読めなければ null） */
function serverCommand(v: unknown): string | null {
  if (!isRecord(v)) return null;
  if (typeof v.command === "string") return [v.command, ...strings(v.args)].join(" ");
  const url = [v.url, v.serverUrl, v.httpUrl].find((u): u is string => typeof u === "string");
  return url ?? null;
}

/** MCP サーバーの表（{ 名前: { command, args } か { url } }）から拾う。設定ファイル自身が止めているもの（enabled = false）は起動しないので除く */
export function mcpsIn(servers: unknown, at: FoundAt): FoundMcp[] {
  if (!isRecord(servers)) return [];
  return Object.entries(servers)
    .filter(([, v]) => !(isRecord(v) && v.enabled === false))
    .map(([name, v]) => ({ ...at, name, command: serverCommand(v) }));
}

/** Claude の設定の disabledMcpjsonServers（.mcp.json の MCP のうち、設定が止めているものの名前。Claude Code はどの設定の分も足し合わせて止める） */
export const claudeDisabledMcpjson = (settings: unknown): string[] => (isRecord(settings) ? strings(settings.disabledMcpjsonServers) : []);

/** Claude の設定の enabledPlugins（{ "名前@置き場": true }）で入れるプラグイン */
export function claudePlugins(settings: unknown, at: FoundAt): FoundPlugin[] {
  const enabled = isRecord(settings) && isRecord(settings.enabledPlugins) ? settings.enabledPlugins : {};
  return Object.entries(enabled)
    .filter(([, on]) => on !== false && on !== null)
    .map(([name]) => ({ ...at, name }));
}

/** MCP サーバーの表を持つ設定（.mcp.json・agy の mcp_config.json の mcpServers・Codex の mcp_servers） */
export const serversOf = (config: unknown, key: "mcpServers" | "mcp_servers"): unknown => (isRecord(config) ? config[key] : null);
