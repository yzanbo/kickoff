import { asRecord } from "@shared/foundation/record";
import { toolUse } from "@shared/ai/claudeTools";
import { subagentTool, type AcpSubagentCall } from "@/features/ai/core/providers/acp/delegation";
import { clipToolResult } from "@/features/ai/core/providers/shared/events";
import type { AgyTranscriptStep } from "./subagentTranscript";

/**
 * Antigravity サブエージェントの transcript 内のツール呼び出し・GENERIC 結果を
 * Kickoff の共通記録形（Claude Code の名前・入力形）へ変換する純粋関数群
 */

export interface ConvertedSubagentTool {
  name: string;
  input: Record<string, unknown>;
  /** 親エージェント宛ての send_message（SubagentHandback）の報告本文 */
  handbackMessage?: string;
  /** 入れ子サブエージェント（invoke_subagent）の起動情報 */
  nestedLaunch?: AcpSubagentCall;
}

const str = (v: unknown): string | undefined => (typeof v === "string" ? v : undefined);
const nonEmpty = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);

/** JSON エンコード文字列またはオブジェクトのツール引数をレコードへ復元する */
export function decodeToolArgs(raw: unknown): Record<string, unknown> {
  if (typeof raw === "string") {
    try {
      return asRecord(JSON.parse(raw));
    } catch {
      return {};
    }
  }
  return asRecord(raw);
}

/** 省略形式 transcript.jsonl（truncated_fields: ["tool_calls"]）で二重 JSON 文字列化された引数値を 1 回ほどく */
function unwrapTruncatedArgs(args: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(args)) {
    if (typeof v === "string" && v.startsWith('"') && v.endsWith('"')) {
      try {
        const parsed = JSON.parse(v) as unknown;
        out[k] = typeof parsed === "string" ? parsed : v;
        continue;
      } catch {
        // 途中切り詰めで閉じ引用符が壊れている文字列はそのまま残す
      }
    }
    out[k] = v;
  }
  return out;
}

function convertEditTool(args: Record<string, unknown>): ConvertedSubagentTool {
  const targetPath = str(args.Path) ?? str(args.TargetFile) ?? str(args.file_path) ?? "";
  if (Array.isArray(args.Edits) && args.Edits.length > 0) {
    const edits = args.Edits.map((item) => {
      const e = asRecord(item);
      return {
        old_string: str(e.Target) ?? str(e.old_string) ?? "",
        new_string: str(e.Replacement) ?? str(e.new_string) ?? "",
      };
    });
    return toolUse.multiEdit(targetPath, edits);
  }
  if (typeof args.Target === "string" || typeof args.Replacement === "string") {
    return toolUse.edit(targetPath, {
      old_string: str(args.Target) ?? "",
      new_string: str(args.Replacement) ?? "",
    });
  }
  return toolUse.edit(targetPath);
}

function convertMcpTool(args: Record<string, unknown>, mcpServers: readonly string[]): ConvertedSubagentTool {
  const server = str(args.ServerName);
  const tool = str(args.ToolName);
  const decoded = decodeToolArgs(args.Arguments);
  const validCore = Boolean(server && mcpServers.includes(server) && tool && /^[A-Za-z0-9_-]+$/.test(tool));
  return { name: validCore ? `mcp__${server}__${tool}` : "call_mcp_tool", input: decoded };
}

/**
 * Antigravity のツール名・引数を Kickoff 共通形へ変換する。
 * update_steps 等は元名のまま返し、親チャットの ToDo へは流さない
 */
export function convertAgySubagentTool(
  name: string,
  rawArgs: unknown,
  ctx: { parentConvId: string; mcpServers: readonly string[]; truncatedToolCalls?: boolean },
): ConvertedSubagentTool {
  const decoded = decodeToolArgs(rawArgs);
  const args = ctx.truncatedToolCalls ? unwrapTruncatedArgs(decoded) : decoded;
  switch (name) {
    case "read_file":
      return toolUse.read(str(args.Path) ?? str(args.file_path) ?? str(args.path) ?? "");
    case "run_command": {
      const cmd = args.CommandLine ?? args.command ?? args.cmd;
      const command = Array.isArray(cmd) ? cmd.map(String).join(" ") : (str(cmd) ?? "");
      return toolUse.bash(command);
    }
    case "edit_file":
      return convertEditTool(args);
    case "write_file": {
      const targetPath = str(args.Path) ?? str(args.TargetFile) ?? str(args.file_path) ?? "";
      const content = str(args.Content) ?? str(args.CodeContent) ?? str(args.content);
      return toolUse.write(targetPath, content);
    }
    case "search_web":
      return toolUse.webSearch(str(args.query) ?? str(args.Query) ?? "");
    case "call_mcp_tool":
      return convertMcpTool(args, ctx.mcpServers);
    case "invoke_subagent": {
      const role = nonEmpty(args.Role);
      const subagentType = nonEmpty(args.TypeName);
      const launch: AcpSubagentCall = {
        description: role ?? subagentType ?? "サブエージェント",
        prompt: nonEmpty(args.Prompt),
        subagentType,
      };
      return { ...subagentTool(launch), nestedLaunch: launch };
    }
    case "send_message": {
      const recipient = str(args.Recipient) ?? str(args.recipient) ?? str(args.to) ?? "";
      const message = str(args.Message) ?? str(args.message) ?? "";
      if (recipient === ctx.parentConvId) {
        return { ...toolUse.subagentHandback(message), handbackMessage: message };
      }
      return toolUse.sendMessage(recipient, message);
    }
    default:
      return { name, input: args };
  }
}

/** GENERIC ステップの先頭に付く `Created At:` / `Completed At:` 行だけを取り除く */
export function stripGenericTimestamps(content: string): string {
  const lines = content.split("\n");
  let i = 0;
  while (i < lines.length && /^(?:Created At|Completed At):\s/.test(lines[i])) i++;
  return lines.slice(i).join("\n");
}

/**
 * GENERIC ステップを結果として扱える状態か判定し、表示用の文面とエラー判定を返す。
 * status: "RUNNING" でも裏タスク起動通知など本文がある場合は非エラーの完了結果として確定し、空本文時のみ pending: true で待つ
 */
export function classifyGenericResult(step: AgyTranscriptStep): { pending: boolean; isError: boolean; content: string } {
  const stripped = stripGenericTimestamps(step.content ?? "");
  const errorText = typeof step.error === "string" && step.error.trim() ? step.error.trim() : "";
  if (step.status === "RUNNING") {
    if (!stripped.trim() && !errorText) return { pending: true, isError: false, content: "" };
    return { pending: false, isError: errorText.length > 0 && !stripped.trim(), content: clipToolResult(stripped.trim() ? stripped : errorText) };
  }
  const isError =
    step.status === "ERROR" ||
    step.status === "CANCELED" ||
    step.status === "INVALID" ||
    errorText.length > 0 ||
    (typeof step.exit_code === "number" && step.exit_code !== 0);
  const body = stripped.trim() ? stripped : errorText;
  const clipped = clipToolResult(body);
  const content = clipped || (isError ? (step.status === "CANCELED" ? "キャンセルされました" : "失敗しました") : "");
  return { pending: false, isError, content };
}
