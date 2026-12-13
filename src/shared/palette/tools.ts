// Kickoff の中を探して開くツール（kickoff_chat の search_kickoff・open_tool_view・open_settings）の、画面とスマホに出す表示名と記録の行の文
import { aiToolViewOf, type AiToolView } from "@shared/foundation/aiToolView";
import { AI_OPEN_SETTINGS_TOOL, AI_OPEN_TOOL_VIEW_TOOL, AI_SEARCH_KICKOFF_TOOL, describeOpenSettings, describeOpenToolView, describeSearchKickoff } from "./aiOpen";

/** Kickoff の中を探すツールの表示（コアのツールの title にも同じ名前を使う。下の 2 つも同じ） */
export const SEARCH_KICKOFF_VIEW = aiToolViewOf(AI_SEARCH_KICKOFF_TOOL, "Kickoff の中を探す", describeSearchKickoff);

/** ツールパネルの画面を開くツールの表示 */
export const OPEN_TOOL_VIEW_VIEW = aiToolViewOf(AI_OPEN_TOOL_VIEW_TOOL, "画面を開く", describeOpenToolView);

/** 設定を開くツールの表示 */
export const OPEN_SETTINGS_VIEW = aiToolViewOf(AI_OPEN_SETTINGS_TOOL, "設定を開く", describeOpenSettings);

/** パレットの機能のツールの表示の表 */
export const PALETTE_TOOL_VIEWS: readonly AiToolView[] = [SEARCH_KICKOFF_VIEW, OPEN_TOOL_VIEW_VIEW, OPEN_SETTINGS_VIEW];
