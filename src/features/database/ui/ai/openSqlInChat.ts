// チャットの AI が流した SQL（db_query）・用意した SQL（open_sql）を、そのプロジェクトのツールパネルの DB クライアントの新しい SQL のタブで開く
// （共通のチャットはプロジェクトの DB の画面を持たないので、全 DB の共通の接続の DB クライアントで開く）
import type { Chat } from "@shared/chat/types";
import type { DbConnection } from "@shared/database/types";
import { isPopoutWindow } from "@/foundation/ui/navigation/popout";
import { postToMainWindow } from "@/foundation/ui/navigation/mainWindow";
import { openNewSqlTab } from "@/features/database/ui/dbClientTabs";
import { dbSurfaceKey } from "@/features/database/ui/state/surface";
import { readSetting, writeSetting } from "@/foundation/ui/storage";
import { storage } from "@/features/database/ui/storage";
import { isCommonProjectId, openToolView } from "@/features/projects/ui";
import { navigate } from "@/foundation/ui/navigation/router";
import { ALL_DB_ROUTE, allDbSelectedText, parseAllDbSelected } from "@/features/database/ui/state/allDbSelection";
import { confirmLeaveAllDb } from "@/features/database/ui/state/allDbLeave";
import type { OpenTargetHandler } from "@/foundation/ui/navigation/open";

/** openSqlInChat の差し替え可能な依存（テストから通常チャット / 共通チャットの分岐を確かめるため） */
export interface OpenSqlInChatDeps {
  isCommon?: typeof isCommonProjectId;
  isPopout?: typeof isPopoutWindow;
  postMain?: typeof postToMainWindow;
  openTool?: typeof openToolView;
  goToAllDb?: typeof navigate;
  confirmLeave?: typeof confirmLeaveAllDb;
}

/**
 * ツールパネルの DB クライアント（ツールパネルを別ウィンドウへ移していればそちら。DB だけの別ウィンドウには届かない）に、その接続の新しい SQL のタブを足して sql を書く。
 * 作業場所はチャットの作業場所に切り替える。共通のチャットは全 DB の画面で開く
 */
export function openSqlInChat(
  chat: Pick<Chat, "id" | "project_id" | "parent_chat_id" | "worktree_path">,
  connection: Pick<DbConnection, "id">,
  sql: string,
  deps: OpenSqlInChatDeps = {},
): Promise<void> | void {
  const { isCommon = isCommonProjectId, isPopout = isPopoutWindow, postMain = postToMainWindow, openTool = openToolView, goToAllDb = navigate, confirmLeave = confirmLeaveAllDb } = deps;
  if (isCommon(chat.project_id)) {
    // 別ウィンドウの中からは、メインのウィンドウに丸ごと頼む（保存していない表の変更を聞く登録簿と全 DB の画面はメインにある）
    if (isPopout()) {
      postMain("open", { target: { kind: "databaseSql", chat: { id: chat.id, project_id: chat.project_id, parent_chat_id: chat.parent_chat_id, worktree_path: chat.worktree_path }, connectionId: connection.id, sql }, options: {} });
      return;
    }
    return openSqlInAllDb(chat.project_id, connection.id, sql, { goToAllDb, confirmLeave });
  }
  openTool(chat.project_id, "db", {
    kind: "dbSql",
    connectionId: connection.id,
    sql,
    ...(chat.worktree_path ? { worktree: chat.worktree_path } : {}),
  });
}

/** 置き場所の DB クライアントに、その接続の新しい SQL のタブを足して sql を書く（全 DB 用: まだ描いていなくても localStorage に足せる） */
function addSqlTab(surfaceKey: string, connectionId: number, sql: string) {
  const next = openNewSqlTab(readSetting(storage.settings.tabs(surfaceKey)), connectionId);
  // SQL のタブは開いたときに書きかけを読むので、先に書いておく
  if (next.active) writeSetting(storage.settings.sqlDraft(`${surfaceKey}:${next.active}`), sql);
  writeSetting(storage.settings.tabs(surfaceKey), next);
}

/**
 * 全 DB の画面で、共通の接続の新しい SQL のタブに sql を入れて開く（メインのウィンドウで流す）。
 * 全 DB でほかのプロジェクトの DB クライアントを開いていれば、裏の AI が開くときも保存していない表の変更を先に聞く（断られたらタブを足すだけ）
 */
async function openSqlInAllDb(projectId: number, connectionId: number, sql: string, { goToAllDb, confirmLeave }: { goToAllDb: typeof navigate; confirmLeave: typeof confirmLeaveAllDb }) {
  addSqlTab(dbSurfaceKey({ kind: "all", projectId }), connectionId, sql);
  const current = parseAllDbSelected(readSetting(storage.settings.allSelected));
  if (current && current.projectId !== projectId && !(await confirmLeave("共通の接続の SQL のタブを開きます。"))) return;
  writeSetting(storage.settings.allSelected, allDbSelectedText({ projectId, connectionId }));
  goToAllDb(ALL_DB_ROUTE);
}

/** AI の open_sql・db_query の「SQL のタブで開く」の受け手（open({ kind: "databaseSql" })。行き先の型は chat の aiOpenRequests.ts が足す） */
export const databaseSqlTarget: OpenTargetHandler<"databaseSql"> = {
  kind: "databaseSql",
  open({ chat, connectionId, sql }) {
    openSqlInChat(chat, { id: connectionId }, sql);
    return true;
  },
};
