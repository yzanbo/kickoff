// チャットの AI が Kickoff の中を探して開くツール（kickoff_chat の search_kickoff・open_tool_view・open_settings）の、コアと画面で共有する名前・頼みの形・記録の行の文。
// 頼みは chat の open_view で画面に届く（@shared/chat/openView.ts の OpenViewRequest がこの形を含む。palette は chat より下なので、形はここに置く）

/** Kickoff の中を探すツールの名前 */
export const AI_SEARCH_KICKOFF_TOOL = "mcp__kickoff_chat__search_kickoff";

/** ツールパネルの画面を開くツールの名前 */
export const AI_OPEN_TOOL_VIEW_TOOL = "mcp__kickoff_chat__open_tool_view";

/** 設定を開くツールの名前 */
export const AI_OPEN_SETTINGS_TOOL = "mcp__kickoff_chat__open_settings";

/**
 * 画面を開くときに、その画面で選ぶ 1 件（持ち主の機能がコアで引いて決める）。
 * container の compose は Docker の画面の見出しのキーで、worktree は compose のある作業場所（本体は null）。db_table の object はテーブルかビュー
 */
export type ToolViewItem =
  | { kind: "task"; number: number }
  | { kind: "branch"; name: string }
  | { kind: "container"; compose: string; service: string; worktree: string | null }
  | { kind: "db_connection"; connection_id: number }
  | { kind: "db_table"; connection_id: number; database: string | null; schema: string | null; name: string; object: "table" | "view" }
  | { kind: "github_item"; item_kind: "pr" | "issue"; number: number }
  | { kind: "ci_run"; run_id: number }
  | { kind: "trash_item"; id: string }
  | { kind: "ai_config_file"; path: string; line: number | null };

/** AI が画面に頼む「開く」のうち、palette のツールが頼むもの（頼んだチャットの系譜 lineage は chat が足す） */
export type PaletteOpenRequest =
  /** ツールパネルの画面（view は画面の名前。worktree はそのチャットの作業場所で、本体は null。作業場所に付く画面はそこへ切り替える。item はその画面で選ぶ 1 件） */
  | { kind: "tool_view"; project_id: number; worktree: string | null; view: string; item: ToolViewItem | null }
  /** 設定の節（item はその節の欄で、そこまでスクロールして光らせる。project_id が null ならアプリの設定、あればそのプロジェクトの設定） */
  | { kind: "settings"; project_id: number | null; section: string; item: string | null };

/** 記録の行に出す文（「「テーマ」」） */
export function describeSearchKickoff(input: Record<string, unknown>): string {
  return typeof input.query === "string" ? `「${input.query}」` : "";
}

/** 記録の行に出す文（「docker（db）」。item を省いたら画面だけ） */
export function describeOpenToolView(input: Record<string, unknown>): string {
  const view = typeof input.view === "string" ? input.view : "";
  return typeof input.item === "string" && input.item ? `${view}（${input.item}）` : view;
}

/** 記録の行に出す文（「app:display/settings.theme」） */
export function describeOpenSettings(input: Record<string, unknown>): string {
  return typeof input.id === "string" ? input.id : "";
}
