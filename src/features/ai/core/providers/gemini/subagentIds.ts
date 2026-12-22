// agy の会話が起こしたサブエージェントの会話の ID を、孫まで集める（会話を消すと読めなくなるので、消す前に読む）
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { extractInvokeSubagentLink } from "./subagentRecords";

/** 1 つの会話が直に起こしたサブエージェント（本体がない・読めなければ空） */
function childIds(dbPath: string): string[] {
  let db: DatabaseSync | null = null;
  try {
    db = new DatabaseSync(dbPath, { readOnly: true });
    db.exec("PRAGMA busy_timeout = 200;");
    // 長い会話の全部の行をここで読むとコアが止まるので、起こした行だけを SQL で選ぶ
    const rows = db.prepare("SELECT step_payload FROM steps WHERE instr(step_payload, CAST('invoke_subagent' AS BLOB)) > 0 ORDER BY idx").all() as { step_payload: unknown }[];
    return rows.flatMap((r) => (r.step_payload instanceof Uint8Array ? (extractInvokeSubagentLink(r.step_payload)?.conversationId ?? []) : []));
  } catch {
    return [];
  } finally {
    db?.close();
  }
}

/** sessionId の会話の下のサブエージェントの ID（自分は入れない）。読み漏らしても、消す側が agy の --dry-run の対象と見比べて止まる */
export function agySubagentIds(agyDir: string, sessionId: string): string[] {
  const found = new Set<string>();
  const queue = [sessionId];
  for (let id = queue.shift(); id !== undefined; id = queue.shift()) {
    for (const child of childIds(path.join(agyDir, "conversations", `${id}.db`))) {
      if (child === sessionId || found.has(child) || path.basename(child) !== child) continue;
      found.add(child);
      queue.push(child);
    }
  }
  return [...found];
}
