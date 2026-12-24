// SQL のタブで、流さずに終えた残りの文を「流していません」として並べる
import type { SqlStatement } from "@shared/database/sqlStatements";
import type { StatementRun } from "./sqlRuns";

/** 流した文（done）の後ろに、残りの文を流していない文として足す（1 つも流していなければ、前の一覧を残すので空のまま） */
export function skipRest(statements: readonly SqlStatement[], done: readonly StatementRun[]): StatementRun[] {
  const last = done.at(-1);
  if (!last) return [];
  return [...done, ...statements.slice(done.length).map((s): StatementRun => ({ sql: s.text, write: last.write, connectionId: last.connectionId, skipped: true }))];
}
