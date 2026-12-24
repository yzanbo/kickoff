// SQL のタブの流れ（sqlRunner.ts）を部品につなぐ: 流す・さらに読む・止める・コミット / 取り消す・使っていない間の扱い
import { useEffect, useEffectEvent, useState } from "react";
import type { SqlStatement } from "@shared/database/sqlStatements";
import { connectionPlaceOf, runPlaceOf } from "@shared/database/runPlace";
import { errorMessage } from "@shared/foundation/errors";
import { createSerial } from "@shared/foundation/serial";
import type { DbConnection } from "@shared/database/types";
import { dbApi, dbAt, dbSession } from "@/features/database/ui/api";
import { alert } from "@/foundation/ui/kit/ask";
import { useController } from "@/foundation/ui/store";
import type { DbSqlTab } from "@/features/database/ui/dbClientTabs";
import { useDbClient } from "@/features/database/ui/state/dbClientContext";
import { estimateRowsBytes, useResultBudget } from "@/features/database/ui/state/resultBudget";
import { connectionCuts, isSqlClosed, isSqlPending, refreshSqlPending, setSqlPending } from "@/features/database/ui/state/sqlSessions";
import type { useSqlWrite } from "@/features/database/ui/write/useSqlWrite";
import { createSqlRunner, type SqlPort, type SqlTarget } from "./sqlRunner";
import { useIdleFinish } from "./useSqlTabLife";

const sessionOf = (t: SqlTarget) => dbSession(t.projectId, t.connectionId, t.tabKey);

const sqlPort: SqlPort = {
  serial: createSerial(),
  send: async (t, body) => {
    const result = await dbApi("POST /api/projects/:projectId/db-connections/:connectionId/sql", { ...dbAt(t.projectId, t.connectionId, t.worktree), body: { session: t.tabKey, place: t.connectionPlace, ...body } });
    setSqlPending(t.tabKey, result.in_transaction);
    return result;
  },
  cancel: (t) => void dbApi("POST /api/projects/:projectId/db-connections/:connectionId/sessions/:session/cancel", sessionOf(t)).catch(() => {}),
  refreshPending: (t) => refreshSqlPending(t.projectId, t.connectionId, t.tabKey),
  isPending: isSqlPending,
  isClosed: isSqlClosed,
  cuts: connectionCuts,
};

/** 何かした（打つ・流す・続きを読む）は activity で知らせる（10 分の時計を数え直す） */
export function useSqlRun({ tab, connection, worktree, active, pending, write }: { tab: DbSqlTab; connection: DbConnection; worktree: string | null; active: boolean; pending: boolean; write: ReturnType<typeof useSqlWrite> }) {
  const client = useDbClient();
  const [{ runs, shown, busy, restoring }, runner] = useController(() => createSqlRunner(sqlPort), []);
  const [finishing, setFinishing] = useState(false);
  const target: SqlTarget = { projectId: client.projectId, connectionId: connection.id, place: runPlaceOf(connection, worktree), connectionPlace: connectionPlaceOf(connection), worktree, tabKey: tab.key, engine: connection.engine };

  // 開いたときに、DB 側の接続がトランザクションの途中かを読み直す（画面を読み込み直しても印を戻す）
  const readPending = useEffectEvent(() => void sqlPort.refreshPending(target));
  useEffect(() => readPending(), [client.projectId, connection.id, tab.key]);

  // トランザクションの途中で 10 分何もしなければ、コミットか取り消しを聞いて切る
  const markActive = useIdleFinish(pending, connection, tab.key);
  const activity = () => {
    markActive();
    write.touch();
  };

  const execute = async (statements: SqlStatement[]) => {
    if (busy === "run" || statements.length === 0) return;
    activity();
    if (!(await write.confirmRun(statements))) return;
    // 押したときに書き込む間だったか（流している途中に戻っても、この回は同じ様子で流す）
    await runner.execute(target, statements, write.on);
    activity();
  };

  const more = (index: number) => {
    activity();
    void runner.more(target, index);
  };

  const finish = async (how: "commit" | "rollback") => {
    setFinishing(true);
    const session = sessionOf(target);
    const request = how === "commit" ? dbApi("POST /api/projects/:projectId/db-connections/:connectionId/sessions/:session/commit", session) : dbApi("POST /api/projects/:projectId/db-connections/:connectionId/sessions/:session/rollback", session);
    await request.then(
      // 何かした（10 分を数え直す）に数えない。時間が来てトランザクションの終わりを待っていたら、ここで読み取り専用に戻す
      (st) => {
        setSqlPending(tab.key, st.in_transaction);
        runner.resume();
      },
      async (e: unknown) => {
        // 変更が消えていれば印も外す（残ると、またコミットできるように見える）
        await sqlPort.refreshPending(target);
        await alert(how === "commit" ? "コミットできませんでした" : "取り消せませんでした", errorMessage(e));
      },
    );
    setFinishing(false);
  };

  // 裏のタブの結果が多すぎれば捨て、戻ったら読み取りの文だけ流し直す。流している間は量を数えない（捨てられない）
  const bytes = runs.reduce((sum, r) => sum + (r.result ? estimateRowsBytes(r.result.rows) : 0), 0);
  useResultBudget(`${client.surfaceKey}:${tab.key}`, busy ? 0 : bytes, active, runner.evict);
  // コミットしていない印が変わっても知らせない（接続を切ったときも印が下り、切った接続をすぐつなぎ直してしまう）
  const watch = useEffectEvent(() => runner.watch(active ? target : null));
  useEffect(() => watch(), [runner, active, client.projectId, target.place, worktree, tab.key]);

  return { runs, place: target.place, shown, setShown: runner.show, busy, restoring, finishing, activity, execute, more, stop: () => runner.stop(target), finish };
}
