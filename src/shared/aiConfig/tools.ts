// AI の設定を開く AI のツール（kickoff_chat の open_ai_config）の表示名と記録の行の文
import { aiToolId, aiToolViewOf, type AiToolView } from "@shared/foundation/aiToolView";

/** AI の設定のタブを開くツールの記録の名前 */
const AI_OPEN_AI_CONFIG_TOOL = aiToolId({ server: "kickoff_chat", name: "open_ai_config" });

/** 記録の行に出す文（「~/.claude/settings.json（12 行）」） */
function describeOpenAiConfig(input: Record<string, unknown>): string {
  const file = typeof input.path === "string" ? input.path : "";
  if (!file) return "";
  return typeof input.line === "number" && Number.isInteger(input.line) && input.line > 0 ? `${file}（${input.line} 行）` : file;
}

/** AI の設定の機能のツールの表示の表 */
export const AI_CONFIG_TOOL_VIEWS: readonly AiToolView[] = [
  aiToolViewOf(AI_OPEN_AI_CONFIG_TOOL, "AI の設定を開く", describeOpenAiConfig),
];
