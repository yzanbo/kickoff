// SQL のタブごとの、トランザクションの途中か（タブの列の「コミットしていない」印と、SQL のタブの画面で共通に読む）。画面の中だけ（ウィンドウを閉じれば消える。DB 側は閉じたら取り消す）
import { errorMessage } from "@shared/foundation/errors";
import type { DbConnection } from "@shared/database/types";
import { dbApi, dbOne, dbSession } from "@/features/database/ui/api";
import { alert, choose, confirm } from "@/foundation/ui/kit/ask";
import { createTabFlags } from "./tabFlags";

const pending = createTabFlags();

/** そのタブがトランザクションの途中かを覚える（変わったときだけ知らせる） */
export const setSqlPending = (key: string, inTransaction: boolean) => pending.set(key, inTransaction);

/** そのタブがトランザクションの途中か（描く中では useSqlPending で読む） */
export const isSqlPending = (key: string): boolean => pending.has(key);

/** トランザクションの途中かをコアに聞き直して、印をそろえる（失敗しても投げない） */
export const refreshSqlPending = (projectId: number, connectionId: number, key: string): Promise<void> =>
  dbApi("GET /api/projects/:projectId/db-connections/:connectionId/sessions/:session", dbSession(projectId, connectionId, key))
    .then((s) => setSqlPending(key, s.in_transaction))
    .catch(() => {});

/** 変更が消えたタブの印を外し、このウィンドウで印の付いていたタブの数を返す */
export function dropLostTransactions(keys: readonly string[]): number {
  const lost = keys.filter(isSqlPending);
  for (const key of lost) setSqlPending(key, false);
  return lost.length;
}

/** 閉じた SQL のタブ（キーは使い回さないので、外さない） */
const closed = new Set<string>();

/** タブを閉じた印を付ける（待っている文を、閉じたあとに送らせない） */
export const markSqlClosed = (key: string) => void closed.add(key);

export const isSqlClosed = (key: string): boolean => closed.has(key);

/** 接続を切った回数（接続ごと） */
const cuts = new Map<number, number>();

/** その接続を切った回数（流し始めたときと違えば、続きを送ってつなぎ直さない） */
export const connectionCuts = (connectionId: number): number => cuts.get(connectionId) ?? 0;

/** 切るように頼む。切ると、流している文は答えの前に失敗で返るので、頼む前に数える（切らなかったら戻す） */
async function askDisconnect(projectId: number, connectionId: number, force: boolean) {
  const count = (by: number) => cuts.set(connectionId, connectionCuts(connectionId) + by);
  count(1);
  try {
    const result = await dbApi("POST /api/projects/:projectId/db-connections/:connectionId/disconnect", { ...dbOne(projectId, connectionId), body: { force } });
    if (!result.disconnected) count(-1);
    return result;
  } catch (e) {
    count(-1);
    throw e;
  }
}

/** そのタブがトランザクションの途中か */
export const useSqlPending = (key: string): boolean => pending.useFlag(key);

/**
 * SQL のタブを閉じる・切る前に、コミットしていなければ「コミット / 取り消す」を聞いてから接続を閉じる（取り消すなら接続を閉じて捨てる）。
 * やめたら false（タブを閉じない）。onClose は、閉じると決まって接続を閉じる直前に呼ぶ
 */
export async function finishSession(projectId: number, c: DbConnection, session: string, { title = "コミットしていない変更があります", onClose }: { title?: string; onClose?: () => void } = {}): Promise<boolean> {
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
      // 変更が消えていれば印も外す（残ると、またコミットできるように見える）
      await refreshSqlPending(projectId, c.id, session);
      await alert("コミットできませんでした", errorMessage(e));
      return false;
    }
  }
  onClose?.();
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
    let result = await askDisconnect(projectId, c.id, false);
    if (!result.disconnected) {
      const ok = await confirm({
        title: "コミットしていない SQL のタブがあります",
        message: `「${c.name}」の SQL のタブ ${result.pending_sessions.length} 個に、コミットしていない変更があります。取り消して切りますか？（コミットするなら、先にそのタブでコミットしてください）`,
        confirmLabel: "取り消して切る",
        danger: true,
      });
      if (!ok) return;
      result = await askDisconnect(projectId, c.id, true);
    }
    for (const session of result.pending_sessions) setSqlPending(session, false);
  } catch (e) {
    await alert("接続を切れませんでした", errorMessage(e));
  }
}
