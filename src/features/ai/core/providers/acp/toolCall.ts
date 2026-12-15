import { asRecord } from "@shared/foundation/record";
import { toolUse } from "@shared/ai/claudeTools";
import { blockText } from "@/features/ai/core/providers/shared/events";
import type { ToolCall, ToolCallContent } from "./protocol";

const str = (v: unknown): string | undefined => (typeof v === "string" ? v : undefined);

/** コマンドの文（rawInput の command・agy の CommandLine。配列ならつなぐ。なければ題） */
export function commandOf(call: ToolCall): string {
  const raw = asRecord(call.rawInput);
  const command = raw.command ?? raw.cmd ?? raw.CommandLine;
  if (Array.isArray(command)) return command.map(String).join(" ");
  return str(command) ?? call.title ?? "";
}

/**
 * 書く・読むファイル（差分・場所・rawInput の file_path / path。agy は頭が大文字の欄で、読むツールは Path・書くツールは TargetFile。
 * 場所（locations）を付けない頼みでも、守りがパスに当たるように読む）
 */
export function pathsOf(call: ToolCall): string[] {
  const raw = asRecord(call.rawInput);
  const fromDiff = (call.content ?? []).flatMap((c) => (c.type === "diff" ? [c.path] : []));
  const fromLocations = (call.locations ?? []).map((l) => l.path);
  const fromInput = [str(raw.file_path), str(raw.path), str(raw.destination), str(raw.new_path), str(raw.Path), str(raw.TargetFile)].filter((p): p is string => Boolean(p));
  return [...new Set([...fromDiff, ...fromLocations, ...fromInput])];
}

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * コアの MCP サーバーのツールなら、サーバーとツールの名前。名前・題の書き方は CLI ごとに違う（mcp__<サーバー>__<ツール>・
 * Cursor の <サーバー>/<ツール>・agy の題 "Run mcp_<サーバー>_<ツール>"）。サーバーの名前は語の頭からだけ見る
 * （ほかの MCP サーバーのツールの名前の途中にコアのサーバーの名前があっても、コアのツールとして聞かずに通さないため）
 */
export function mcpToolOf(call: ToolCall, servers: string[]): { server: string; tool: string } | null {
  // ラッパーの呼び先は入力にある。外部サーバーや不正な入力を、表示用の題でコアの呼び出しと判定し直さない。
  if (call.name === "call_mcp_tool") {
    const { ServerName: server, ToolName: tool } = asRecord(call.rawInput);
    return typeof server === "string" && servers.includes(server) && typeof tool === "string" && /^[A-Za-z0-9_-]+$/.test(tool)
      ? { server, tool }
      : null;
  }
  // agy は Lazy MCP のツール定義を read_file で読む。その題にサーバー名が入っても、ファイルの読み取りの守りを当てる。
  if (call.name === "read_file" && call.kind === "read") return null;
  const runMcp = /^Run ([A-Za-z0-9_-]+) from MCP server (\S+)$/;
  const explicit = runMcp.exec(call.title ?? "") ?? runMcp.exec(call.name ?? "");
  if (explicit) return servers.includes(explicit[2]) ? { server: explicit[2], tool: explicit[1] } : null;
  const label = `${call.name ?? ""} ${call.title ?? ""}`;
  const prefixed = /mcp__([A-Za-z0-9_-]+?)__([A-Za-z0-9_-]+)/.exec(label);
  if (prefixed && servers.includes(prefixed[1])) return { server: prefixed[1], tool: prefixed[2] };
  for (const server of servers) {
    const m = new RegExp(`(?:^|[^A-Za-z0-9_-]|(?<![A-Za-z0-9_-])mcp_)${escapeRegExp(server)}[/.:_ -]+([A-Za-z0-9_-]+)`).exec(label);
    if (m) return { server, tool: m[1] };
  }
  return null;
}

function mcpArguments(rawInput: unknown): Record<string, unknown> {
  const args = asRecord(rawInput).Arguments;
  if (typeof args !== "string") return asRecord(args);
  try {
    return asRecord(JSON.parse(args));
  } catch {
    return {};
  }
}

/** ツールの呼び出しを Claude Code の形（名前・入力）にする（ファイルの変更は差分ごとに分ける） */
export function callAsTools(call: ToolCall, servers: string[]): { name: string; input: Record<string, unknown> }[] {
  const mcp = mcpToolOf(call, servers);
  if (call.name === "call_mcp_tool") {
    const name = mcp ? `mcp__${mcp.server}__${mcp.tool}` : call.name;
    return [{ name, input: mcpArguments(call.rawInput) }];
  }
  if (mcp) return [{ name: `mcp__${mcp.server}__${mcp.tool}`, input: asRecord(call.rawInput) }];
  const diffs = (call.content ?? []).filter((c): c is Extract<ToolCallContent, { type: "diff" }> => c.type === "diff");
  const path = pathsOf(call)[0] ?? "";
  switch (call.kind) {
    case "execute":
      return [toolUse.bash(commandOf(call))];
    case "edit":
      if (diffs.length === 0) return [toolUse.edit(path)];
      return diffs.map((d) => (d.oldText == null ? toolUse.write(d.path, d.newText) : toolUse.edit(d.path, { old_string: d.oldText, new_string: d.newText })));
    case "delete":
      return [toolUse.multiEdit(path, [{ old_string: diffs[0]?.oldText ?? "", new_string: "" }], { deleted: true })];
    case "read":
      return [toolUse.read(path)];
    case "search":
      return [toolUse.grep(str(asRecord(call.rawInput).pattern) ?? str(asRecord(call.rawInput).query) ?? call.title ?? "", path || undefined)];
    case "fetch":
      return [toolUse.webFetch(str(asRecord(call.rawInput).url) ?? call.title ?? "")];
    default:
      return [{ name: call.name || call.title || "Tool", input: { ...asRecord(call.rawInput), ...(call.title ? { description: call.title } : {}) } }];
  }
}

/** ツールの結果の文（文の塊・rawOutput。差分は文にしない） */
export function resultText(call: ToolCall): string {
  const blocks = (call.content ?? []).flatMap((c) => (c.type === "content" ? [blockText(c.content)] : []));
  if (blocks.length > 0) return blocks.join("\n");
  const out = call.rawOutput;
  if (typeof out === "string") return out;
  const raw = asRecord(out);
  const textOut = str(raw.output) ?? str(raw.stdout) ?? str(raw.text) ?? str(raw.content);
  if (textOut !== undefined) return textOut;
  return out === undefined || out === null ? "" : JSON.stringify(out);
}

/** ファイルを変えるツールは差分が届くまで記録に出さない（Claude Code の編集の形にするため） */
export const waitsForDiff = (call: ToolCall) =>
  (call.kind === "edit" || call.kind === "delete") &&
  !(call.content ?? []).some((c) => c.type === "diff") &&
  call.status !== "completed" &&
  call.status !== "failed";
