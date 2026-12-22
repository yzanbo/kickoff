// 作業場所の AI の設定の置き場を読む（読むだけで何も動かさない。読むファイルの大きさと、並べるファイルの数に上限）。
// 作業を始めるかの門から毎回呼ぶので、決まった設定ファイルだけを読み、そのほかは名前を並べるだけにする
import fs from "node:fs";
import path from "node:path";
import { CONFIG_PLACES, FOUND_FILES_MAX, type FoundConfig } from "@shared/projectTrust/types";
import type { ProviderId } from "@shared/settings/types";
import { claudeDisabledMcpjson, claudePlugins, codexNotify, commandsIn, mcpsIn, parseConfig, serversOf, type FoundAt } from "./parse";

/** 1 つの設定ファイルを読む上限（バイト。超えたら読めないものとして並べる） */
const FILE_MAX = 1024 * 1024;
/** agy のプラグインを読む数の上限 */
const PLUGINS_MAX = 20;
/** そのほかのファイルを探す深さの上限（置き場の中のフォルダの段数） */
const WALK_DEPTH = 4;

/** 読んでいる途中のもの（claudeDisabled: Claude の設定が止めている .mcp.json の MCP の名前。最後に外して返さない） */
type Found = Omit<FoundConfig, "places" | "files" | "more_files"> & { claudeDisabled: string[] };

/** 読む設定ファイル（作業場所からの相対パス・AI・形・読んだ値から拾うもの） */
interface ConfigReader {
  file: string;
  provider: ProviderId;
  format: "json" | "toml";
  read(value: unknown, at: FoundAt, out: Found): void;
}

const claudeSettings = (value: unknown, at: FoundAt, out: Found) => {
  out.hooks.push(...commandsIn(value, at));
  out.plugins.push(...claudePlugins(value, at));
  out.claudeDisabled.push(...claudeDisabledMcpjson(value));
};
const hooksOnly = (value: unknown, at: FoundAt, out: Found) => void out.hooks.push(...commandsIn(value, at));
const mcpJson = (value: unknown, at: FoundAt, out: Found) => void out.mcps.push(...mcpsIn(serversOf(value, "mcpServers"), at));

const READERS: readonly ConfigReader[] = [
  { file: ".claude/settings.json", provider: "claude", format: "json", read: claudeSettings },
  { file: ".claude/settings.local.json", provider: "claude", format: "json", read: claudeSettings },
  { file: ".mcp.json", provider: "claude", format: "json", read: mcpJson },
  {
    file: ".codex/config.toml",
    provider: "codex",
    format: "toml",
    read: (value, at, out) => {
      out.hooks.push(...commandsIn(value, at, ["mcp_servers"]), ...codexNotify(value, at));
      out.mcps.push(...mcpsIn(serversOf(value, "mcp_servers"), at));
    },
  },
  { file: ".codex/hooks.json", provider: "codex", format: "json", read: hooksOnly },
  { file: ".agents/hooks.json", provider: "gemini", format: "json", read: hooksOnly },
  { file: ".agents/mcp_config.json", provider: "gemini", format: "json", read: mcpJson },
];

/** そのほかのファイルに並べない、置き場の中の場所（Claude Code がワークツリーを作る所・CLI の内部の印のファイル） */
const SKIP_WALK = new Set([".claude/worktrees"]);

/** 設定ファイルを読んで拾う（なければ何もしない。読めない・大きすぎるなら unreadable に並べる） */
function readConfig(dir: string, reader: ConfigReader, out: Found, read: Set<string>) {
  const full = path.join(dir, reader.file);
  let stat: fs.Stats;
  try {
    stat = fs.statSync(full);
  } catch {
    return;
  }
  if (!stat.isFile()) return;
  read.add(reader.file);
  const value = stat.size > FILE_MAX ? null : parseConfig(safeRead(full), reader.format);
  if (value === null) out.unreadable.push(reader.file);
  else reader.read(value, { file: reader.file, provider: reader.provider }, out);
}

const safeRead = (file: string): string => {
  try {
    return fs.readFileSync(file, "utf8");
  } catch {
    return "";
  }
};

const listDir = (dir: string): fs.Dirent[] => {
  try {
    return fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
  } catch {
    return [];
  }
};

/** agy のプラグイン（.agents/plugins/<名前>/。中の hooks.json・mcp_config.json も読む） */
function readAgyPlugins(dir: string, out: Found, read: Set<string>) {
  const plugins = listDir(path.join(dir, ".agents/plugins")).filter((e) => e.isDirectory() && !e.name.startsWith("."));
  for (const plugin of plugins.slice(0, PLUGINS_MAX)) {
    const base = `.agents/plugins/${plugin.name}`;
    out.plugins.push({ file: base, provider: "gemini", name: plugin.name });
    readConfig(dir, { file: `${base}/hooks.json`, provider: "gemini", format: "json", read: hooksOnly }, out, read);
    readConfig(dir, { file: `${base}/mcp_config.json`, provider: "gemini", format: "json", read: mcpJson }, out, read);
  }
}

/** 置き場の中のそのほかのファイル（読んだ設定ファイル・隠しファイル・リンクの先は除く。上限を超えたら more を立てる） */
function walkFiles(dir: string, rel: string, depth: number, read: Set<string>, acc: { files: string[]; more: boolean }) {
  for (const entry of listDir(path.join(dir, rel))) {
    if (acc.more) return;
    const child = `${rel}/${entry.name}`;
    if (entry.name.startsWith(".") || SKIP_WALK.has(child) || read.has(child)) continue;
    if (entry.isDirectory()) {
      if (depth < WALK_DEPTH) walkFiles(dir, child, depth + 1, read, acc);
    } else if (acc.files.length >= FOUND_FILES_MAX) acc.more = true;
    else acc.files.push(child);
  }
}

/**
 * Claude Code が作った内部のフォルダだけの .claude か。砂場でコマンドを流すたびに空の .claude/.cc-writes を作るので、
 * 数えると、AI の設定のないプロジェクトでも次の発言で信頼を聞いて止まる。
 * リンク・ほかのものが混ざるもの・読めないものは、設定があるかもしれないので当てはめない（読めなければ listDir が空を返す）
 */
function isOnlyClaudeInternal(dir: string): boolean {
  const place = path.join(dir, ".claude");
  if (!fs.lstatSync(place, { throwIfNoEntry: false })?.isDirectory()) return false;
  const entries = listDir(place);
  return entries.length === 1 && entries[0]?.name === ".cc-writes" && entries[0].isDirectory();
}

/** 作業場所の AI の設定（置き場がなければ空。読むだけで、どの CLI も動かさない） */
export function scanWorkplace(dir: string): FoundConfig {
  const places = CONFIG_PLACES.filter((place) => fs.existsSync(path.join(dir, place)) && !(place === ".claude" && isOnlyClaudeInternal(dir)));
  const out: Found = { hooks: [], mcps: [], plugins: [], unreadable: [], claudeDisabled: [] };
  const acc = { files: [] as string[], more: false };
  if (places.length === 0) return { places, hooks: [], mcps: [], plugins: [], unreadable: [], files: acc.files, more_files: false };
  const read = new Set<string>();
  for (const reader of READERS) readConfig(dir, reader, out, read);
  readAgyPlugins(dir, out, read);
  for (const place of places) if (place !== ".mcp.json") walkFiles(dir, place, 1, read, acc);
  // Claude の設定が止めている .mcp.json の MCP は起動しないので数えない（設定ファイル自身が止めているものと同じ）
  const { claudeDisabled, ...found } = out;
  const disabled = new Set(claudeDisabled);
  const mcps = found.mcps.filter((m) => !(m.provider === "claude" && m.file === ".mcp.json" && disabled.has(m.name)));
  return { places, ...found, mcps, files: acc.files, more_files: acc.more };
}
