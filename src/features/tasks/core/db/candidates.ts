// タスク候補の店。状態（candidate_items。行があるのは完了・取消にした（戻した）候補だけ）と記録（candidate_events。Kickoff の操作で入れた・変えた候補だけ）。
// パスはタスク候補のフォルダからの相対で、どちらも候補を動かす・消す・ほかのプロジェクトへ移すと同じように付いていく
import type { DatabaseSync } from "node:sqlite";
import { isUnder, remapPrefix } from "@shared/foundation/path";
import type { Actor, CandidateEvent, CandidateEventDetail, CandidateState } from "@shared/tasks/types";
import type { Clock } from "@/foundation/core/clock";
import { candidateEventsTable, candidateItemsTable } from "@/features/tasks/core/schema";

export type CandidateRow = ReturnType<ReturnType<typeof candidateItemsTable.on>["list"]>[number];

/** 店の中の記録（path = いまのタスク候補のフォルダからの相対パス） */
export type StoredCandidateEvent = CandidateEvent & { path: string };

/**
 * from（フォルダならその中のもの。"" はタスク候補のフォルダごと）の中の path を、to（"" はタスク候補の直下）の下の同じ場所へ写したパス。
 * タスク候補ごと（""）は区切りの「/」を付け外しするので、remapPrefix とは分けて扱う
 */
export function rebasedPath(path: string, from: string, to: string): string {
  if (from !== "" && to !== "") return remapPrefix(path, from, to);
  if (path === from) return to;
  const rest = from === "" ? path : path.slice(from.length + 1);
  return to === "" ? rest : `${to}/${rest}`;
}

export function createCandidateStore(db: DatabaseSync, clock: Pick<Clock, "iso">) {
  const rows = candidateItemsTable.on(db);
  const events = candidateEventsTable.on(db);
  const get = (projectId: number, path: string): CandidateRow | undefined => rows.one("project_id = ? AND path = ?", [projectId, path]);
  const toEvent = (r: ReturnType<typeof events.list>[number]): StoredCandidateEvent => ({
    id: r.id,
    path: r.path,
    actor: r.actor,
    created_at: r.created_at,
    detail: { ...r.detail, kind: r.kind } as CandidateEventDetail,
  });
  const eventsUnder = (projectId: number, path: string) => events.list("project_id = ?", [projectId]).filter((e) => isUnder(e.path, path));
  return {
    get,
    list: (projectId: number): CandidateRow[] => rows.list("project_id = ?", [projectId]),
    /** 状態を変える（reason が undefined なら前の理由を残す。戻しても理由は消さず、次に取消にするときの下書きにする） */
    set(projectId: number, path: string, state: CandidateState, reason?: string): CandidateRow {
      const now = clock.iso();
      const current = get(projectId, path);
      if (current) return rows.update(current.id, { state, state_changed_at: now, ...(reason !== undefined ? { cancel_reason: reason } : {}) });
      return rows.insert({ project_id: projectId, path, state, cancel_reason: reason ?? null, state_changed_at: now });
    },
    /** 記録を足す（Kickoff の操作で入れた・名前か見出しを変えたとき。時刻はいま） */
    addEvent(projectId: number, path: string, actor: Actor, detail: CandidateEventDetail): void {
      const { kind, ...rest } = detail;
      events.insert({ project_id: projectId, path, kind, actor, detail: rest, created_at: clock.iso() });
    },
    /** プロジェクトの記録（古い順） */
    events: (projectId: number): StoredCandidateEvent[] => events.list("project_id = ?", [projectId]).map(toEvent),
    /** 1 つの候補の記録（古い順） */
    eventsOf: (projectId: number, path: string): StoredCandidateEvent[] => events.list("project_id = ? AND path = ?", [projectId, path]).map(toEvent),
    /**
     * 候補（フォルダならその中のもの。"" はタスク候補のフォルダごと）の状態と記録を消す（タスク候補のフォルダから出た・同じパスに別の候補が来た）。
     * keep の中のものは残す（タスク候補の中で動かす候補自身のもの）
     */
    removeUnder(projectId: number, path: string, keep: string | null = null): void {
      const drop = (p: string) => isUnder(p, path) && (keep === null || !isUnder(p, keep));
      for (const r of rows.list("project_id = ?", [projectId])) if (drop(r.path)) rows.remove(r.id);
      for (const e of events.list("project_id = ?", [projectId])) if (drop(e.path)) events.remove(e.id);
    },
    /**
     * 候補（フォルダならその中のもの。"" はタスク候補のフォルダごと）をほかのプロジェクトのタスク候補へ動かしたあと、状態と記録を行き先へ写す（状態は完了・取消と理由・
     * 変えた時刻、記録は人と時刻のまま）。行き先にあった前の候補の残りは呼ぶ側が先に消し、元の行も呼ぶ側が消す
     */
    transfer(fromProjectId: number, from: string, toProjectId: number, to: string): void {
      for (const r of rows.list("project_id = ?", [fromProjectId])) {
        if (!isUnder(r.path, from)) continue;
        const path = rebasedPath(r.path, from, to);
        const values = { state: r.state, cancel_reason: r.cancel_reason, state_changed_at: r.state_changed_at };
        const current = get(toProjectId, path);
        if (current) rows.update(current.id, values);
        else rows.insert({ project_id: toProjectId, path, ...values });
      }
      for (const e of eventsUnder(fromProjectId, from))
        events.insert({ project_id: toProjectId, path: rebasedPath(e.path, from, to), kind: e.kind, actor: e.actor, detail: e.detail, created_at: e.created_at });
    },
    /** 候補を動かしたあと、状態と記録を付け替える（フォルダならその中のもの。行き先にあった前の候補の残りは呼ぶ側が先に消す） */
    move(projectId: number, from: string, to: string): void {
      if (from === to) return;
      for (const r of rows.list("project_id = ?", [projectId])) if (isUnder(r.path, from)) rows.update(r.id, { path: remapPrefix(r.path, from, to) });
      for (const e of eventsUnder(projectId, from)) events.update(e.id, { path: remapPrefix(e.path, from, to) });
    },
  };
}
