// AI がショートカットを読むツール（kickoff_chat の list_shortcuts）の、コアと画面とスマホで共有する名前と記録の行の文
import { aiToolViewOf, type AiToolView } from "@shared/foundation/aiToolView";

/** ショートカットを読むツールの名前 */
export const AI_LIST_SHORTCUTS_TOOL = "mcp__kickoff_chat__list_shortcuts";

/** 記録の行に出す文（絞った文と、変えたものだけの印。どちらもなければ空） */
export function describeListShortcuts(input: Record<string, unknown>): string {
  const query = typeof input.query === "string" ? input.query.trim() : "";
  return [query && `「${query}」`, input.changed_only === true && "変えたものだけ"].filter(Boolean).join("・");
}

/** ショートカットを読むツールの表示（コアのツールの title にも同じ名前を使う） */
export const LIST_SHORTCUTS_VIEW = aiToolViewOf(AI_LIST_SHORTCUTS_TOOL, "ショートカットを見る", describeListShortcuts);

/** 設定の機能のツールの表示の表 */
export const SETTINGS_TOOL_VIEWS: readonly AiToolView[] = [LIST_SHORTCUTS_VIEW];
