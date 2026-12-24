// SQL のタブの、使っていない間の扱い: トランザクションの途中で 10 分何もしなければ聞いて切る
import { useEffect, useEffectEvent, useRef } from "react";
import { DB_SESSION_IDLE_MS, type DbConnection } from "@shared/database/types";
import { useDbClient } from "@/features/database/ui/state/dbClientContext";
import { finishSession } from "@/features/database/ui/state/sqlSessions";

/**
 * トランザクションの途中（pending）で DB_SESSION_IDLE_MS 何もしなければ、「10 分何もしていないので、接続を切ります」と
 * コミット / 取り消すを聞いて切る（やめたら、また 10 分後に聞く）。何かしたら返す関数を呼ぶ
 */
export function useIdleFinish(pending: boolean, connection: DbConnection, session: string): () => void {
  const client = useDbClient();
  const lastActive = useRef(Date.now());
  const finish = useEffectEvent(() => finishSession(client.projectId, connection, session, { title: "10 分何もしていないので、接続を切ります" }));
  useEffect(() => {
    if (!pending) return;
    let timer: number | undefined;
    const check = async () => {
      const left = DB_SESSION_IDLE_MS - (Date.now() - lastActive.current);
      if (left > 0) {
        timer = window.setTimeout(() => void check(), left);
        return;
      }
      const done = await finish();
      if (!done) {
        lastActive.current = Date.now();
        timer = window.setTimeout(() => void check(), DB_SESSION_IDLE_MS);
      }
    };
    timer = window.setTimeout(() => void check(), Math.max(0, DB_SESSION_IDLE_MS - (Date.now() - lastActive.current)));
    return () => window.clearTimeout(timer);
  }, [pending, connection.id, session]);
  return () => {
    lastActive.current = Date.now();
  };
}
