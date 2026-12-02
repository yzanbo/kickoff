// チャットの AI が流した SQL（db_query）・用意した SQL（open_sql）を、そのチャットの右の欄の DB クライアントの新しい SQL のタブで開く
// （共通のチャットは右の欄に DB を出さないので、全 DB の共通の接続の DB クライアントで開く）
import type { Chat } from "@shared/chat/types";
import type { DbConnection } from "@shared/database/types";
import { isPopoutWindow, parsePopout } from "@/foundation/ui/navigation/popout";
import { postToMainWindow } from "@/foundation/ui/navigation/windowBus";
import { openInRootSide, rootChatOf, knownChat } from "@/features/chat/ui";
import { openNewSqlTab } from "@/features/database/ui/dbClientTabs";
import { dbSurfaceKey } from "@/features/database/ui/state/surface";
import { readSetting, writeSetting } from "@/foundation/ui/storage";
import { storage } from "@/features/database/ui/storage";
import { openTab } from "@/features/panel/ui";
import { isCommonProjectId, projectViewTab } from "@/features/projects/ui";
import { navigate } from "@/foundation/ui/navigation/router";
import { ALL_DB_ROUTE, allDbSelectedText, parseAllDbSelected } from "@/features/database/ui/state/allDbSelection";
import { confirmLeaveAllDb } from "@/features/database/ui/state/allDbLeave";
import type { OpenTargetHandler } from "@/foundation/ui/navigation/open";

/**
 * 右の欄（子チャットなら、いちばん上の親の右の欄）の DB クライアントに、その接続の新しい SQL のタブを足して sql を書き、DB クライアントを開く。
 * 開いているタブは localStorage に置くので、別ウィンドウの中からはタブだけ足して、開くのはメインのウィンドウに頼む
 */
export function openSqlInChat(chat: Pick<Chat, "id" | "project_id" | "parent_chat_id" | "worktree_path">, connection: Pick<DbConnection, "id">, sql: string) {
  if (isCommonProjectId(chat.project_id)) {
    // 別ウィンドウの中からは、メインのウィンドウに丸ごと頼む（保存していない表の変更を聞く登録簿と全 DB の画面はメインにある）
    if (isPopoutWindow()) return postToMainWindow("open", { target: { kind: "databaseSql", chat: { id: chat.id, project_id: chat.project_id, parent_chat_id: chat.parent_chat_id, worktree_path: chat.worktree_path }, connectionId: connection.id, sql }, options: {} });
    return void openSqlInAllDb(chat.project_id, connection.id, sql);
  }
  const root = rootChatOf(chat, (id) => knownChat(id));
  addSqlTab(dbSurfaceKey({ kind: "chat", chatId: root.id }), connection.id, sql);
  const target = { chatId: root.id, projectId: chat.project_id, ...(chat.worktree_path ? { worktree: chat.worktree_path } : {}) };
  if (parsePopout(location.hash) !== undefined) return postToMainWindow("dockPopout", { route: { kind: "database", ...target } });
  openInRootSide(chat.id, (_rootId, side) => openTab(side, projectViewTab({ ...target, view: "db" })));
}

/** 置き場所の DB クライアントに、その接続の新しい SQL のタブを足して sql を書く（開いているタブは localStorage にあるので、描いていなくても足せる） */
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
async function openSqlInAllDb(projectId: number, connectionId: number, sql: string) {
  addSqlTab(dbSurfaceKey({ kind: "all", projectId }), connectionId, sql);
  const current = parseAllDbSelected(readSetting(storage.settings.allSelected));
  if (current && current.projectId !== projectId && !(await confirmLeaveAllDb("共通の接続の SQL のタブを開きます。"))) return;
  writeSetting(storage.settings.allSelected, allDbSelectedText({ projectId, connectionId }));
  navigate(ALL_DB_ROUTE);
}

/** AI の open_sql・db_query の「SQL のタブで開く」の受け手（open({ kind: "databaseSql" })。行き先の型は chat の aiOpenRequests.ts が足す） */
export const databaseSqlTarget: OpenTargetHandler<"databaseSql"> = {
  kind: "databaseSql",
  open({ chat, connectionId, sql }) {
    openSqlInChat(chat, { id: connectionId }, sql);
    return true;
  },
};
