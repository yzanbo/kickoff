import type { DatabaseSync } from "node:sqlite";
import type { Notify } from "@/foundation/core/db/common";
import { tx } from "@/foundation/core/db/tx";
import type { McpRef } from "@shared/projectTrust/contract";
import type { McpAnswer, McpDecision, ProjectTrust, TrustState } from "@shared/projectTrust/types";
import { projectTrustTable } from "@/features/projectTrust/core/schema";

export type TrustStore = ReturnType<typeof createTrustStore>;

/**
 * プロジェクトの信頼（表 project_trust）と、覚えた MCP の答え（表 project_trust_mcps）。行のないプロジェクトは未確認。
 * 変えたら、2 つの表を書き終えてから 1 回だけ知らせる（そのプロジェクトの分を丸ごと）
 */
export function createTrustStore(db: DatabaseSync, onChange: Notify) {
  // 行の表の知らせは使わない（MCP の答えを書く前に出てしまう）
  const rows = projectTrustTable.on(db, () => {});
  const selectMcps = db.prepare("SELECT file, name, answer, decided_at FROM project_trust_mcps WHERE project_id = ? ORDER BY file, name");
  const insertUse = db.prepare("INSERT OR IGNORE INTO project_trust_mcps (project_id, file, name, answer) VALUES (?, ?, ?, 'use')");
  const upsertAnswer = db.prepare(
    "INSERT INTO project_trust_mcps (project_id, file, name, answer) VALUES (?, ?, ?, ?) ON CONFLICT (project_id, file, name) DO UPDATE SET answer = excluded.answer, decided_at = excluded.decided_at",
  );
  const deleteMcp = db.prepare("DELETE FROM project_trust_mcps WHERE project_id = ? AND file = ? AND name = ?");

  // node:sqlite の行は prototype のないオブジェクトなので、ふつうのオブジェクトに写す（ルートの応答と知らせで同じ形に）
  const mcpsOf = (projectId: number): McpDecision[] =>
    selectMcps.all(projectId).map((r) => ({ file: String(r.file), name: String(r.name), answer: r.answer as McpAnswer, decided_at: String(r.decided_at) }));
  const get = (projectId: number): ProjectTrust => {
    const row = rows.get(projectId);
    return { project_id: projectId, trust: row?.trust ?? null, decided_at: row?.decided_at ?? null, mcps: mcpsOf(projectId) };
  };
  const changed = (projectId: number): ProjectTrust => {
    const trust = get(projectId);
    onChange({ type: "project_trust", trust });
    return trust;
  };

  return {
    get,
    /**
     * 信頼を決める。信頼したら、いまある MCP（use）を「使う」と覚える（信頼の確かめに並べた MCP は、信頼すれば全部動く）。
     * 前に答えた MCP はそのまま（取り消して信頼し直しても、使わないにしたものを使うに戻さない）
     */
    decide(projectId: number, trust: TrustState, use: readonly McpRef[] = []): ProjectTrust {
      tx(db, () => {
        if (rows.get(projectId)) rows.update(projectId, { trust });
        else rows.insert({ project_id: projectId, trust });
        if (trust === "trusted") for (const m of use) insertUse.run(projectId, m.file, m.name);
      });
      return changed(projectId);
    },
    /** MCP に答える（前の答えは置き換える） */
    answer(projectId: number, answers: readonly (McpRef & { answer: McpAnswer })[]): ProjectTrust {
      tx(db, () => {
        for (const a of answers) upsertAnswer.run(projectId, a.file, a.name, a.answer);
      });
      return changed(projectId);
    },
    /** 覚えた答えを忘れる（その MCP がまだあれば、次にまた聞く） */
    forget(projectId: number, refs: readonly McpRef[]): ProjectTrust {
      tx(db, () => {
        for (const r of refs) deleteMcp.run(projectId, r.file, r.name);
      });
      return changed(projectId);
    },
  };
}
