// SQL のタブごとの、トランザクションの途中か（タブの列の「コミットしていない」印と、SQL のタブの画面で共通に読む）。画面の中だけ（ウィンドウを閉じれば消える。DB 側は閉じたら取り消す）
import { errorMessage } from "@shared/foundation/errors";
import type { DbConnection } from "@shared/database/types";
import { dbApi, dbOne, dbSession } from "@/features/database/ui/api";
import { alert, choose, confirm } from "@/foundation/ui/kit/ask";
import { createTabFlags } from "./tabFlags";

const pending = createTabFlags();

/** そのタブがトランザクションの途中かを覚える（変わったときだけ知らせる） */
export const setSqlPending = (key: string, inTransaction: boolean) => pending.set(key, inTransaction);

/** そのタブがトランザクションの途中か */
export const useSqlPending = (key: string): boolean => pending.useFlag(key);

/**
 * SQL のタブを閉じる・切る前に、コミットしていなければ「コミット / 取り消す」を聞いてから接続を閉じる（取り消すなら接続を閉じて捨てる）。
 * やめたら false（タブを閉じない）
 */
export async function finishSession(projectId: number, c: DbConnection, session: string, title = "コミットしていない変更があります"): Promise<boolean> {
  const { in_transaction } = await dbApi("GET /api/projects/:projectId/db-connections/:connectionId/sessions/:session", dbSession(projectId, c.id, session)).catch(() => ({ in_transaction: false }));
  if (in_transaction) {
    const choice = await choose({
      title,
      message: `「${c.name}」で流した変更をコミットしますか？「取り消す」を選ぶと、変更は捨てます。`,
      choices: [
        { value: "commit", label: "コミット", primary: true },
        { value: "rollback", label: "取り消す" },
      ],
    }).then((r) => r?.value ?? null);
    // やめたら閉じない
    if (choice === null) return false;
    try {
      if (choice === "commit") await dbApi("POST /api/projects/:projectId/db-connections/:connectionId/sessions/:session/commit", dbSession(projectId, c.id, session));
    } catch (e) {
      await alert("コミットできませんでした", errorMessage(e));
      return false;
    }
  }
  await dbApi("DELETE /api/projects/:projectId/db-connections/:connectionId/sessions/:session", dbSession(projectId, c.id, session)).catch(() => {});
  setSqlPending(session, false);
  return true;
}

/**
 * 接続を切る（木・テーブル・SQL のタブ・AI のワーカーの接続をすべて閉じる。次に使えばつなぎ直す）。
 * コミットしていない SQL のタブがあれば、取り消して切るか聞く（やめたら切らない）
 */
export async function disconnectConnection(projectId: number, c: DbConnection): Promise<void> {
  try {
    let result = await dbApi("POST /api/projects/:projectId/db-connections/:connectionId/disconnect", { ...dbOne(projectId, c.id), body: { force: false } });
    if (!result.disconnected) {
      const ok = await confirm({
        title: "コミットしていない SQL のタブがあります",
        message: `「${c.name}」の SQL のタブ ${result.pending_sessions.length} 個に、コミットしていない変更があります。取り消して切りますか？（コミットするなら、先にそのタブでコミットしてください）`,
        confirmLabel: "取り消して切る",
        danger: true,
      });
      if (!ok) return;
      result = await dbApi("POST /api/projects/:projectId/db-connections/:connectionId/disconnect", { ...dbOne(projectId, c.id), body: { force: true } });
    }
    for (const session of result.pending_sessions) setSqlPending(session, false);
  } catch (e) {
    await alert("接続を切れませんでした", errorMessage(e));
  }
}
