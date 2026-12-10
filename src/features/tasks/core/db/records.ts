// タスクの記録（task_events）と確かめ（task_proposals）の店
import type { DatabaseSync } from "node:sqlite";
import type { Actor, InboxEvent, InboxEventDetail, ProposalPayload, ProposalStatus, TaskEvent, TaskEventDetail, TaskProposal, TaskState } from "@shared/tasks/types";
import type { Clock } from "@/foundation/core/clock";
import { tx } from "@/foundation/core/db/tx";

/** 受け箱の候補の記録の種類を、タスクにしたあとの記録の種類へ（中身は同じ形のまま写す） */
const TASK_EVENT_OF_INBOX = { added: "inbox_added", moved: "inbox_moved" } as const satisfies Record<InboxEventDetail["kind"], TaskEventDetail["kind"]>;

/** 新しい確かめ（タスクか受け箱の候補のどちらか） */
export interface NewProposal {
  project_id: number;
  task_id: number | null;
  inbox_path: string | null;
  payload: ProposalPayload;
  note: string | null;
  chat_id: number | null;
}

interface ProposalRow {
  id: number;
  project_id: number;
  task_id: number | null;
  task_number: number | null;
  inbox_path: string | null;
  kind: string;
  payload: string;
  note: string | null;
  chat_id: number | null;
  status: ProposalStatus;
  created_at: string;
  resolved_at: string | null;
}

/** 確かめの行と、つながるタスクの ID（店の外で状態を確かめるのに使う） */
export type StoredProposal = TaskProposal & { task_id: number | null };

const SELECT_PROPOSAL = "SELECT p.*, t.number AS task_number FROM task_proposals p LEFT JOIN tasks t ON t.id = p.task_id";

const toProposal = (r: ProposalRow): StoredProposal => ({
  id: r.id,
  project_id: r.project_id,
  task_id: r.task_id,
  task_number: r.task_number,
  inbox_path: r.inbox_path,
  payload: { ...JSON.parse(r.payload), kind: r.kind } as ProposalPayload,
  note: r.note,
  chat_id: r.chat_id,
  status: r.status,
  created_at: r.created_at,
  resolved_at: r.resolved_at,
});

export function createTaskRecords(db: DatabaseSync, clock: Pick<Clock, "iso">) {
  const insertEvent = db.prepare("INSERT INTO task_events (task_id, kind, actor, detail, created_at) VALUES (?, ?, ?, ?, ?)");
  const selectEvents = db.prepare("SELECT id, kind, actor, detail, created_at FROM task_events WHERE task_id = ? ORDER BY id");
  const insertProposal = db.prepare("INSERT INTO task_proposals (project_id, task_id, inbox_path, kind, payload, note, chat_id, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?)");
  const resolveOne = db.prepare("UPDATE task_proposals SET status = ?, resolved_at = ? WHERE id = ? AND status = 'pending'");

  const proposalById = (id: number): StoredProposal | undefined => {
    const row = db.prepare(`${SELECT_PROPOSAL} WHERE p.id = ?`).get(id) as ProposalRow | undefined;
    return row ? toProposal(row) : undefined;
  };
  /** タスクか出したチャットの確かめ（まだ押されていないものを新しい順に全部と、済んだものを新しい limit 件） */
  const proposalsBy = (column: "task_id" | "chat_id", id: number, limit: number): StoredProposal[] => {
    const pending = db.prepare(`${SELECT_PROPOSAL} WHERE p.${column} = ? AND p.status = 'pending' ORDER BY p.id DESC`).all(id) as unknown as ProposalRow[];
    const done = db.prepare(`${SELECT_PROPOSAL} WHERE p.${column} = ? AND p.status <> 'pending' ORDER BY p.id DESC LIMIT ?`).all(id, limit) as unknown as ProposalRow[];
    return [...pending, ...done].map(toProposal);
  };

  return {
    events: {
      add(taskId: number, actor: Actor, detail: TaskEventDetail): void {
        const { kind, ...rest } = detail;
        insertEvent.run(taskId, kind, actor, JSON.stringify(rest), clock.iso());
      },
      /** 控えから戻す（状態の移り変わりを、控えの時刻のまま足す） */
      restore(taskId: number, history: readonly { from: TaskState; to: TaskState; reason: string | null; actor: Actor; at: string }[]): void {
        tx(db, () => {
          for (const h of history) insertEvent.run(taskId, "state", h.actor, JSON.stringify({ from: h.from, to: h.to, reason: h.reason }), h.at);
        });
      },
      /** 受け箱の候補の記録を、元の人と時刻のまま写す（タスクにしたとき。記録は ID の順に読むので、作ったことの記録より先に呼ぶ） */
      fromInbox(taskId: number, events: readonly InboxEvent[]): void {
        tx(db, () => {
          for (const e of events) {
            const { kind, ...rest } = e.detail;
            insertEvent.run(taskId, TASK_EVENT_OF_INBOX[kind], e.actor, JSON.stringify(rest), e.created_at);
          }
        });
      },
      list(taskId: number): TaskEvent[] {
        const rows = selectEvents.all(taskId) as { id: number; kind: string; actor: Actor; detail: string; created_at: string }[];
        return rows.map((r) => ({ id: r.id, actor: r.actor, created_at: r.created_at, detail: { ...JSON.parse(r.detail), kind: r.kind } as TaskEventDetail }));
      },
    },
    proposals: {
      get: proposalById,
      /** 出す（同じタスク・候補の同じ種類のまだ押されていない確かめは、置き換わった扱いにする） */
      add(p: NewProposal): StoredProposal {
        return tx(db, () => {
          const now = clock.iso();
          if (p.task_id !== null) db.prepare("UPDATE task_proposals SET status = 'replaced', resolved_at = ? WHERE task_id = ? AND kind = ? AND status = 'pending'").run(now, p.task_id, p.payload.kind);
          else db.prepare("UPDATE task_proposals SET status = 'replaced', resolved_at = ? WHERE project_id = ? AND inbox_path = ? AND kind = ? AND status = 'pending'").run(now, p.project_id, p.inbox_path, p.payload.kind);
          const { kind, ...payload } = p.payload;
          const { lastInsertRowid } = insertProposal.run(p.project_id, p.task_id, p.inbox_path, kind, JSON.stringify(payload), p.note, p.chat_id, now);
          return proposalById(Number(lastInsertRowid))!;
        });
      },
      /** タスクの確かめ（新しい順。済んだものは新しい limit 件まで） */
      ofTask: (taskId: number, limit = 20): StoredProposal[] => proposalsBy("task_id", taskId, limit),
      /** チャットが出した確かめ（受け箱の候補・ほかのタスクの分も。新しい順。済んだものは新しい limit 件まで） */
      ofChat: (chatId: number, limit = 20): StoredProposal[] => proposalsBy("chat_id", chatId, limit),
      /** プロジェクトのまだ押されていない確かめ */
      pendingOf(projectId: number): StoredProposal[] {
        return (db.prepare(`${SELECT_PROPOSAL} WHERE p.project_id = ? AND p.status = 'pending' ORDER BY p.id`).all(projectId) as unknown as ProposalRow[]).map(toProposal);
      },
      /** そのチャットのつなぎ替えのまだ押されていない確かめ（どのプロジェクトのものも。チャットを消したとき「済んでいます」にする） */
      pendingRelinksOf(chatId: number): StoredProposal[] {
        return (db.prepare(`${SELECT_PROPOSAL} WHERE p.kind = 'relink_chat' AND p.status = 'pending' AND json_extract(p.payload, '$.chat_id') = ? ORDER BY p.id`).all(chatId) as unknown as ProposalRow[]).map(toProposal);
      },
      /** 押した・しない・合わなくなった（まだ押されていないものだけ。変えたら true） */
      resolve(id: number, status: Exclude<ProposalStatus, "pending">): boolean {
        return resolveOne.run(status, clock.iso(), id).changes > 0;
      },
      /** 受け箱の候補を動かしたあと、その候補（フォルダならその中）の確かめを付け替える */
      moveInbox(projectId: number, from: string, to: string): void {
        const rows = db.prepare("SELECT id, inbox_path FROM task_proposals WHERE project_id = ? AND inbox_path IS NOT NULL").all(projectId) as { id: number; inbox_path: string }[];
        for (const r of rows) {
          const next = r.inbox_path === from ? to : r.inbox_path.startsWith(`${from}/`) ? `${to}${r.inbox_path.slice(from.length)}` : null;
          if (next !== null) db.prepare("UPDATE task_proposals SET inbox_path = ? WHERE id = ?").run(next, r.id);
        }
      },
    },
  };
}
