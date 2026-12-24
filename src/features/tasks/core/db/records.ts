// タスクの記録（task_events）と確かめ（task_proposals）の店。行と型の変換（中身の JSON）は表の宣言（tables.ts）から
import type { DatabaseSync, SQLInputValue, SQLOutputValue } from "node:sqlite";
import { remapPrefix } from "@shared/foundation/path";
import type { TaskEvent, TaskEventDetail } from "@shared/tasks/history";
import type { Actor, CandidateEvent, CandidateEventDetail, ProposalPayload, ProposalStatus, TaskProposal, TaskState } from "@shared/tasks/types";
import type { Clock } from "@/foundation/core/clock";
import { pathOrInside } from "@/foundation/core/db/common";
import { tx } from "@/foundation/core/db/tx";
import { taskEventsTable, taskProposalsTable } from "@/features/tasks/core/tables";

/** タスク候補の記録の種類を、タスク化したあとの記録の種類へ（中身は同じ形のまま写す） */
const TASK_EVENT_OF_CANDIDATE = { added: "candidate_added", moved: "candidate_moved" } as const satisfies Record<CandidateEventDetail["kind"], TaskEventDetail["kind"]>;

/** 状態の移り変わり（控えに書き、控えから戻す） */
export interface StateChange {
  from: TaskState;
  to: TaskState;
  reason: string | null;
  actor: Actor;
  at: string;
}

/** 新しい確かめ（タスクかタスク候補のどちらか） */
export interface NewProposal {
  project_id: number;
  task_id: number | null;
  candidate_path: string | null;
  payload: ProposalPayload;
  note: string | null;
  chat_id: number | null;
}

/** 確かめの行と、つながるタスクの ID（店の外で状態を確かめるのに使う） */
export type StoredProposal = TaskProposal & { task_id: number | null };

/** まだ押されていない確かめを引く範囲（タスク 1 つ・プロジェクトのタスク候補 1 つ・プロジェクト全体） */
export type PendingScope = { taskId: number } | { projectId: number; candidatePath?: string };

/** 確かめは、つながるタスクの番号を添えて読む（タスクを消したら null） */
const SELECT_PROPOSAL = "SELECT p.*, t.number AS task_number FROM task_proposals p LEFT JOIN tasks t ON t.id = p.task_id";

export function createTaskRecords(db: DatabaseSync, clock: Pick<Clock, "iso">) {
  const events = taskEventsTable.on(db);
  const proposals = taskProposalsTable.on(db);

  const toDetail = (r: ReturnType<typeof events.list>[number]): TaskEventDetail => ({ ...r.detail, kind: r.kind }) as TaskEventDetail;
  const writeEvent = (taskId: number, kind: TaskEventDetail["kind"], actor: Actor, detail: Record<string, unknown>, at: string): number =>
    events.insert({ task_id: taskId, kind, actor, detail, created_at: at }).id;
  const deleteEventById = db.prepare("DELETE FROM task_events WHERE task_id = ? AND id = ?");
  // 索引 (task_id, id) を新しい方から読み、最初の state の行で止める（要約・片付けの知らせ・見張りがタスクごとに読むので、履歴を全部読まない）
  const lastStateEvent = db.prepare("SELECT * FROM task_events WHERE task_id = ? AND kind = 'state' ORDER BY id DESC LIMIT 1");
  const stateEventsNewestFirst = db.prepare("SELECT * FROM task_events WHERE task_id = ? AND kind = 'state' ORDER BY id DESC");
  const stateChangeOf = (r: ReturnType<typeof events.list>[number]): StateChange[] => {
    const d = toDetail(r);
    return d.kind === "state" ? [{ from: d.from, to: d.to, reason: d.reason, actor: r.actor, at: r.created_at }] : [];
  };

  const toProposal = (r: Record<string, SQLOutputValue>): StoredProposal => {
    const row = proposals.fromRow(r);
    return {
      id: row.id,
      project_id: row.project_id,
      task_id: row.task_id,
      task_number: r.task_number === null ? null : Number(r.task_number),
      candidate_path: row.candidate_path,
      payload: { ...row.payload, kind: row.kind } as ProposalPayload,
      note: row.note,
      chat_id: row.chat_id,
      status: row.status,
      created_at: row.created_at,
      resolved_at: row.resolved_at,
    };
  };
  /** 確かめを読む文（条件と並び。店を作るときに 1 回だけ用意する） */
  const selectProposals = (rest: string) => {
    const statement = db.prepare(`${SELECT_PROPOSAL} WHERE ${rest}`);
    return (...params: SQLInputValue[]): StoredProposal[] => (statement.all(...params) as Record<string, SQLOutputValue>[]).map(toProposal);
  };
  const byId = selectProposals("p.id = ?");
  // タスクか出したチャットの確かめ（まだ押されていないものを新しい順に全部と、済んだものを新しい順に limit 件）
  const pendingNewest = { task_id: selectProposals("p.task_id = ? AND p.status = 'pending' ORDER BY p.id DESC"), chat_id: selectProposals("p.chat_id = ? AND p.status = 'pending' ORDER BY p.id DESC") };
  const doneNewest = {
    task_id: selectProposals("p.task_id = ? AND p.status <> 'pending' ORDER BY p.id DESC LIMIT ?"),
    chat_id: selectProposals("p.chat_id = ? AND p.status <> 'pending' ORDER BY p.id DESC LIMIT ?"),
  };
  const proposalsBy = (column: "task_id" | "chat_id", id: number, limit: number): StoredProposal[] => [...pendingNewest[column](id), ...doneNewest[column](id, limit)];
  const pendingOfTask = selectProposals("p.task_id = ? AND p.status = 'pending' ORDER BY p.id");
  const pendingOfCandidate = selectProposals("p.project_id = ? AND p.candidate_path = ? AND p.status = 'pending' ORDER BY p.id");
  const pendingOfProject = selectProposals("p.project_id = ? AND p.status = 'pending' ORDER BY p.id");
  const pendingRelinks = selectProposals("p.kind = 'relink_chat' AND p.status = 'pending' AND json_extract(p.payload, '$.chat_id') = ? ORDER BY p.id");
  const replaceForTask = db.prepare("UPDATE task_proposals SET status = 'replaced', resolved_at = ? WHERE task_id = ? AND kind = ? AND status = 'pending'");
  const replaceForCandidate = db.prepare("UPDATE task_proposals SET status = 'replaced', resolved_at = ? WHERE project_id = ? AND candidate_path = ? AND kind = ? AND status = 'pending'");
  const resolveOne = db.prepare("UPDATE task_proposals SET status = ?, resolved_at = ? WHERE id = ? AND status = 'pending'");
  // パスとフォルダの中の条件の文は列だけで決まる（値は引くたびに渡す）
  const selectCandidateUnder = db.prepare(`SELECT id, candidate_path FROM task_proposals WHERE project_id = ? AND ${pathOrInside("candidate_path", "").sql}`);
  const setCandidatePath = db.prepare("UPDATE task_proposals SET candidate_path = ? WHERE id = ?");

  const pending = (scope: PendingScope): StoredProposal[] =>
    "taskId" in scope ? pendingOfTask(scope.taskId) : scope.candidatePath !== undefined ? pendingOfCandidate(scope.projectId, scope.candidatePath) : pendingOfProject(scope.projectId);
  const resolve = (id: number, status: Exclude<ProposalStatus, "pending">): boolean => resolveOne.run(status, clock.iso(), id).changes > 0;

  return {
    events: {
      add(taskId: number, actor: Actor, detail: TaskEventDetail): number {
        const { kind, ...rest } = detail;
        return writeEvent(taskId, kind, actor, rest, clock.iso());
      },
      /** 指定 ID のイベントを削除する（修正開始の直前取り消しなど、対外確定前のロールバック用） */
      removeByIds(taskId: number, ids: readonly number[]): void {
        if (ids.length === 0) return;
        tx(db, () => {
          for (const id of ids) deleteEventById.run(taskId, id);
        });
      },
      /** 控えから戻す（状態の移り変わりを、控えの時刻のまま足す） */
      restore(taskId: number, history: readonly StateChange[]): void {
        tx(db, () => {
          for (const h of history) writeEvent(taskId, "state", h.actor, { from: h.from, to: h.to, reason: h.reason }, h.at);
        });
      },
      /** タスク候補の記録を、元の人と時刻のまま写す（タスク化したとき。記録は ID の順に読むので、作ったことの記録より先に呼ぶ） */
      fromCandidate(taskId: number, list: readonly CandidateEvent[]): void {
        tx(db, () => {
          for (const e of list) {
            const { kind, ...rest } = e.detail;
            writeEvent(taskId, TASK_EVENT_OF_CANDIDATE[kind], e.actor, rest, e.created_at);
          }
        });
      },
      list: (taskId: number): TaskEvent[] => events.list("task_id = ?", [taskId]).map((r) => ({ id: r.id, actor: r.actor, created_at: r.created_at, detail: toDetail(r) })),
      /** 状態の移り変わり（控えに書く。古い順） */
      stateChanges: (taskId: number): StateChange[] => events.list("task_id = ? AND kind = 'state'", [taskId]).flatMap(stateChangeOf),
      /** いちばん新しい状態の移り変わり（なければ undefined。片付けの知らせ・レビューの戻る先の求め方が見る最後の行） */
      lastStateChange(taskId: number): StateChange | undefined {
        const row = lastStateEvent.get(taskId) as Record<string, SQLOutputValue> | undefined;
        return row === undefined ? undefined : stateChangeOf(events.fromRow(row))[0];
      },
      /** 状態の移り変わりを新しい順に 1 行ずつ読む（片付けの知らせの戻す先を探す。見つけた所で止めれば、残りの履歴は読まない） */
      *stateChangesNewestFirst(taskId: number): Generator<StateChange> {
        for (const row of stateEventsNewestFirst.iterate(taskId)) yield* stateChangeOf(events.fromRow(row as Record<string, SQLOutputValue>));
      },
    },
    proposals: {
      get: (id: number): StoredProposal | undefined => byId(id)[0],
      /** 出す（同じタスク・候補の同じ種類のまだ押されていない確かめは、置き換わった扱いにする） */
      add(p: NewProposal): StoredProposal {
        return tx(db, () => {
          const now = clock.iso();
          if (p.task_id !== null) replaceForTask.run(now, p.task_id, p.payload.kind);
          else replaceForCandidate.run(now, p.project_id, p.candidate_path, p.payload.kind);
          const { kind, ...payload } = p.payload;
          const row = proposals.insert({ project_id: p.project_id, task_id: p.task_id, candidate_path: p.candidate_path, kind, payload, note: p.note, chat_id: p.chat_id, status: "pending", created_at: now });
          return byId(row.id)[0]!;
        });
      },
      /** タスクの確かめ（新しい順。済んだものは新しい limit 件まで） */
      ofTask: (taskId: number, limit = 20): StoredProposal[] => proposalsBy("task_id", taskId, limit),
      /** チャットが出した確かめ（タスク候補・ほかのタスクの分も。新しい順。済んだものは新しい limit 件まで） */
      ofChat: (chatId: number, limit = 20): StoredProposal[] => proposalsBy("chat_id", chatId, limit),
      /** まだ押されていない確かめ（古い順） */
      pending,
      /** そのチャットのつなぎ替えのまだ押されていない確かめ（どのプロジェクトのものも。チャットを消したとき「済んでいます」にする） */
      pendingRelinksOf: (chatId: number): StoredProposal[] => pendingRelinks(chatId),
      /** 押した・しない・合わなくなった（まだ押されていないものだけ。変えたら true） */
      resolve,
      /** まだ押されていない確かめ（scope の範囲）のうち、match に合うもの（合わなくなったもの）を「済んでいます」にする。そうした確かめ（中身は変える前のまま）を返す */
      staleWhere: (scope: PendingScope, match: (p: StoredProposal) => boolean): StoredProposal[] => pending(scope).filter((p) => match(p) && resolve(p.id, "stale")),
      /** タスク候補を動かしたあと、その候補（フォルダならその中）の確かめを付け替える */
      moveCandidate(projectId: number, from: string, to: string): void {
        const rows = selectCandidateUnder.all(projectId, ...pathOrInside("candidate_path", from).values) as { id: number; candidate_path: string }[];
        for (const r of rows) setCandidatePath.run(remapPrefix(r.candidate_path, from, to), r.id);
      },
    },
  };
}
