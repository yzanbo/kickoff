// DB クライアントのタブを閉じる前の確かめ（種類ごとの表。やめたら false で、タブを閉じない）
import type { DbConnection } from "@shared/database/types";
import { confirm } from "@/foundation/ui/kit/ask";
import type { DbClientTab } from "@/features/database/ui/dbClientTabs";
import { sqlDrafts } from "@/features/database/ui/state/sqlDrafts";
import { finishSession, markSqlClosed } from "@/features/database/ui/state/sqlSessions";
import { unsavedKey, unsavedTables } from "@/features/database/ui/state/tabFlags";

interface CloseContext {
  projectId: number;
  surfaceKey: string;
  /** タブの接続（消した接続なら undefined） */
  connection: DbConnection | undefined;
}

type CloseCheck<K extends DbClientTab["kind"]> = (ctx: CloseContext, tab: Extract<DbClientTab, { kind: K }>) => Promise<boolean>;

const DB_TAB_CLOSE: { [K in DbClientTab["kind"]]: CloseCheck<K> } = {
  // 保存していない変更があれば、捨てるか聞く
  table: async ({ surfaceKey }, tab) =>
    !unsavedTables.has(unsavedKey(surfaceKey, tab.key)) ||
    (await confirm({ title: "保存していない変更があります", message: `「${tab.name}」の変更を保存せずに閉じますか？変更は捨てます。`, confirmLabel: "捨てて閉じる", danger: true })) !== null,
  // コミットしていなければ聞き、DB の接続を閉じて書きかけの SQL を消す
  sql: async ({ projectId, surfaceKey, connection }, tab) => {
    if (connection && !(await finishSession(projectId, connection, tab.key, { onClose: () => markSqlClosed(tab.key) }))) return false;
    sqlDrafts.discard(surfaceKey, tab.key);
    return true;
  },
  er: async () => true,
  note: async () => true,
};

/** もうない接続のタブを探し、その接続の ID を返す（もう開けないので、SQL のタブの書きかけも消す） */
export function takeGoneConnections(surfaceKey: string, tabs: readonly DbClientTab[], exists: (connectionId: number) => boolean): number[] {
  const gone = tabs.filter((t) => !exists(t.connection_id));
  for (const t of gone) if (t.kind === "sql") sqlDrafts.discard(surfaceKey, t.key);
  return gone.map((t) => t.connection_id);
}

/** タブを閉じてよいか（閉じる前の後片付けも済ませる） */
export const canCloseDbTab = (ctx: CloseContext, tab: DbClientTab): Promise<boolean> => (DB_TAB_CLOSE[tab.kind] as CloseCheck<DbClientTab["kind"]>)(ctx, tab as never);
