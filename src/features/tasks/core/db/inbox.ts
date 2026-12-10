// 受け箱の候補の店。状態（inbox_items。行があるのは済・取消にした（戻した）候補だけ）と記録（inbox_events。Kickoff の操作で入れた・変えた候補だけ）。
// パスは受け箱からの相対で、どちらも候補を動かす・消す・ほかのプロジェクトへ移すと同じように付いていく
import type { DatabaseSync } from "node:sqlite";
import { isUnder, remapPrefix } from "@shared/foundation/path";
import type { Actor, InboxEvent, InboxEventDetail, InboxState } from "@shared/tasks/types";
import type { Clock } from "@/foundation/core/clock";
import { inboxEventsTable, inboxItemsTable } from "@/features/tasks/core/schema";

export type InboxRow = ReturnType<ReturnType<typeof inboxItemsTable.on>["list"]>[number];

/** 店の中の記録（path = いまの受け箱からの相対パス） */
export type StoredInboxEvent = InboxEvent & { path: string };

/** from（フォルダならその中のもの。"" は受け箱ごと）の中の path を、ほかのプロジェクトの受け箱の to の下へ写したパス */
function transferredPath(path: string, from: string, to: string): string {
  const rest = from === "" ? path : path.slice(from.length + 1);
  return path === from ? to : to === "" ? rest : `${to}/${rest}`;
}

export function createInboxStore(db: DatabaseSync, clock: Pick<Clock, "iso">) {
  const rows = inboxItemsTable.on(db);
  const events = inboxEventsTable.on(db);
  const get = (projectId: number, path: string): InboxRow | undefined => rows.one("project_id = ? AND path = ?", [projectId, path]);
  const toEvent = (r: ReturnType<typeof events.list>[number]): StoredInboxEvent => ({
    id: r.id,
    path: r.path,
    actor: r.actor,
    created_at: r.created_at,
    detail: { ...r.detail, kind: r.kind } as InboxEventDetail,
  });
  const eventsUnder = (projectId: number, path: string) => events.list("project_id = ?", [projectId]).filter((e) => isUnder(e.path, path));
  return {
    get,
    list: (projectId: number): InboxRow[] => rows.list("project_id = ?", [projectId]),
    /** 状態を変える（reason が undefined なら前の理由を残す。戻しても理由は消さず、次に取消にするときの下書きにする） */
    set(projectId: number, path: string, state: InboxState, reason?: string): InboxRow {
      const now = clock.iso();
      const current = get(projectId, path);
      if (current) return rows.update(current.id, { state, state_changed_at: now, ...(reason !== undefined ? { cancel_reason: reason } : {}) });
      return rows.insert({ project_id: projectId, path, state, cancel_reason: reason ?? null, state_changed_at: now });
    },
    /** 記録を足す（Kickoff の操作で入れた・名前か見出しを変えたとき。時刻はいま） */
    addEvent(projectId: number, path: string, actor: Actor, detail: InboxEventDetail): void {
      const { kind, ...rest } = detail;
      events.insert({ project_id: projectId, path, kind, actor, detail: rest, created_at: clock.iso() });
    },
    /** プロジェクトの記録（古い順） */
    events: (projectId: number): StoredInboxEvent[] => events.list("project_id = ?", [projectId]).map(toEvent),
    /** 1 つの候補の記録（古い順） */
    eventsOf: (projectId: number, path: string): StoredInboxEvent[] => events.list("project_id = ? AND path = ?", [projectId, path]).map(toEvent),
    /** 候補（フォルダならその中のもの。"" は受け箱ごと）の状態と記録を消す（ゴミ箱へ入れた・受け箱の外へ動かした・タスクにした） */
    removeUnder(projectId: number, path: string): void {
      for (const r of rows.list("project_id = ?", [projectId])) if (isUnder(r.path, path)) rows.remove(r.id);
      for (const e of eventsUnder(projectId, path)) events.remove(e.id);
    },
    /**
     * 候補（フォルダならその中のもの。"" は受け箱ごと）をほかのプロジェクトの受け箱へ動かしたあと、状態と記録を行き先へ写す（状態は済・取消と理由・
     * 変えた時刻。行き先に同じパスの行があれば上書き。記録は人と時刻のまま写し、行き先にあった記録は、外で消えた前の候補のものなので捨てる）。元の行は呼ぶ側が消す
     */
    transfer(fromProjectId: number, from: string, toProjectId: number, to: string): void {
      for (const r of rows.list("project_id = ?", [fromProjectId])) {
        if (!isUnder(r.path, from)) continue;
        const path = transferredPath(r.path, from, to);
        const values = { state: r.state, cancel_reason: r.cancel_reason, state_changed_at: r.state_changed_at };
        const current = get(toProjectId, path);
        if (current) rows.update(current.id, values);
        else rows.insert({ project_id: toProjectId, path, ...values });
      }
      for (const e of eventsUnder(toProjectId, to)) events.remove(e.id);
      for (const e of eventsUnder(fromProjectId, from))
        events.insert({ project_id: toProjectId, path: transferredPath(e.path, from, to), kind: e.kind, actor: e.actor, detail: e.detail, created_at: e.created_at });
    },
    /**
     * 候補を動かしたあと、状態と記録を付け替える（フォルダならその中のもの）。行き先に同じ名前の候補はない（ノートの移動が断る）ので、
     * 行き先にあった記録は外で消えた前の候補のものとして捨てる（状態の行は、行き先に行があれば付け替えない）
     */
    move(projectId: number, from: string, to: string): void {
      if (from === to) return;
      for (const r of rows.list("project_id = ?", [projectId])) {
        if (isUnder(r.path, from) && !get(projectId, remapPrefix(r.path, from, to))) rows.update(r.id, { path: remapPrefix(r.path, from, to) });
      }
      const moving = eventsUnder(projectId, from);
      for (const e of eventsUnder(projectId, to)) if (!isUnder(e.path, from)) events.remove(e.id);
      for (const e of moving) events.update(e.id, { path: remapPrefix(e.path, from, to) });
    },
  };
}
