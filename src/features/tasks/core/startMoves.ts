// 頼むボタンの状態の移し。チャットに送る前に移し（startMove）、送れたら控えと知らせを出し（finishStartMove）、送れなければ戻す（rollbackStartMove）。
// 移すのと同じトランザクションで、頼んだチャットを作業を頼まれたチャットにし、新しい依頼の番号を出す（workerEdits.ts）。ロック中の［続ける］は断る（checkAsk も同じ決まり）
import type { Project } from "@shared/projects/types";
import { TASK_STATE_LABELS, type TaskState } from "@shared/chat/chatTask";
import { checkedFixIdsOf, NO_FIX_CHECKS } from "@shared/tasks/findings";
import { lockAskNotice } from "@shared/tasks/lock";
import { TASK_PROMPT_KIND_LABELS, type TaskPromptKind } from "@shared/tasks/prompts";
import { isFixButton, startButtonOf } from "@shared/tasks/startButtons";
import type { Actor } from "@shared/tasks/types";
import type { TaskWorkplace, TaskWorkplaceKind } from "@shared/tasks/workplace";
import { startsImpl } from "@shared/tasks/waits";
import type { Clock } from "@/foundation/core/clock";
import { tx } from "@/foundation/core/db/tx";
import { Conflict } from "@/foundation/core/errors";
import type { TaskRow } from "./db/tasks";
import type { EditNames } from "./edits";
import type { ReservedRequest } from "./requestMark";
import type { TaskService } from "./service";
import type { TaskStateMoves } from "./stateMoves";
import type { TaskStoppedWork } from "./stoppedWork";
import { cancelPlanOf, type StoppedWorkPlan } from "./stoppedWorkModel";
import type { createWorkerEdits } from "./workerEdits";
import { workerOnMove } from "./workerModel";

/** 頼むボタンで移したのを取り消すときに戻すもの（移す前と後の状態・前の状態になった時刻・前の実装の作業場所・足した記録） */
export interface StartMoveUndo {
  /** 移したタスクの行 ID と、そのとき出した依頼の番号（戻すときに、まだその依頼のままかを照らし合わせる） */
  taskId: number;
  request: number;
  from: TaskState;
  to: TaskState;
  prevChangedAt: string;
  /** 前の実装の作業場所（予約は送るときに記録するので、取りやめるときに戻すものがない = null。待つ間に人が記録した場所を消さない） */
  prevImplWorkplace: { kind: TaskWorkplaceKind | null; worktree_path: string | null } | null;
  /** 頼む前の作業を頼まれたチャットと、そのチャットになった時刻・いまの依頼の番号（出した番号は戻さない） */
  prevWorker: { id: number | null; at: string | null; request: number | null };
  /** 移す前の「✓ 待ちが終わりました」の時刻と、そのときの待ち（送れるまでに待ちが変わっていたら、「✓」は戻さない） */
  prevWaits: { endedAt: string | null; ids: number[] };
  eventIds: number[];
}

/** 頼むボタンで移した結果（cancel = 取り消す、前の作業を頼まれたチャットの止まった作業） */
export interface StartedMove {
  row: TaskRow;
  request: number;
  undo: StartMoveUndo;
  cancel: StoppedWorkPlan | null;
}

/** そのボタンで頼めないときの文（画面の古い状態で押した・ほかで状態が変わった） */
export const cannotAskWith = (state: TaskState, kind: TaskPromptKind): string => `${TASK_STATE_LABELS[state]}のタスクには「${TASK_PROMPT_KIND_LABELS[kind]}」で頼めません`;

export function createStartMoves(
  s: TaskService,
  clock: Pick<Clock, "iso">,
  stopped: TaskStoppedWork,
  moves: TaskStateMoves,
  workers: ReturnType<typeof createWorkerEdits>,
  { freeFor }: Pick<EditNames, "freeFor">,
) {
  const waitIdsOf = (t: TaskRow): number[] => s.waits.list(t.id).map((w) => w.id);

  /** 頼むボタンで頼めるかを、チャットを作る前に確かめる（ロック中の［続ける］を断る。startMove も同じ決まりで断る） */
  function checkAsk(project: Project, number: number): void {
    const t = s.require(project, number);
    s.closing.refuse(t.id);
    moves.refuseLocked(t, "user", undefined, lockAskNotice);
  }

  /**
   * 頼むボタンで、チャットに送る前に状態を移し（移す先のないボタン（［続ける］）は移さない）、頼んだチャット（chatId。新しいチャットで作る前なら null で、
   * つないだあとに setWorker）を作業を頼まれたチャットにし、新しい依頼の番号（request。送る依頼の印に入れる）をいまの番号にする。
   * DB だけを原子的に書き、送れたら finishStartMove で控えと知らせを出し（青の状態の［続ける］でほかのチャットを選んだら、cancel で前のチャットとその子孫の
   * 止まった作業も取り消す。送れなければ取り消さない）、送れなければ rollbackStartMove で戻す。
   * いまの状態にそのボタンがなければ断り、ロック中も断る。直すボタンは、直す範囲の ☑ が 0 件なら移さずに断る（直すのは ☑ の付いた指摘だけ。
   * チャットで頼まれたときの自動の ☑ は、入るときの決まりのまま）。入ったときに起きることは setState と同じ。implWorkplace は実装・修正の状態で記録する。
   * reserved = 作業場所を移してから送る予約: 頼んだチャットをほかのタスクから外すのも、止まった作業の取り消し（cancel）も、送るときまで行わない（requestGate.ts の onStart）
   */
  function startMove(
    project: Project,
    number: number,
    kind: TaskPromptKind,
    actor: Actor,
    opts: { chatId: number | null; implWorkplace?: TaskWorkplace | null; reserved?: boolean },
  ): StartedMove {
    const { released, ...started } = tx(
      s.db,
      () => {
        const t = s.require(project, number);
        s.closing.refuse(t.id);
        const button = startButtonOf(t.state, kind);
        if (button === null) throw new Conflict(cannotAskWith(t.state, kind));
        moves.refuseLocked(t, "user", undefined, lockAskNotice);
        if (isFixButton(t.state, kind) && checkedFixIdsOf(t.state, s.reviews.listFindings(t.id)).length === 0) throw new Conflict(NO_FIX_CHECKS);
        const to = button.moveTo ?? t.state;
        const now = clock.iso();
        const prev = { from: t.state, to, prevChangedAt: t.state_changed_at, prevImplWorkplace: opts.reserved ? null : { kind: t.impl_workplace_kind, worktree_path: t.impl_worktree_path } };
        const moved =
          button.moveTo !== null
            ? moves.moveInTx(t, to, { actor, now, reason: null, via: "start", implWorkplace: opts.implWorkplace })
            : { row: moves.recordInTx(t, opts.implWorkplace), eventIds: [] };
        const issued = workers.issueRequest(moved.row);
        const request = issued.last_request_number;
        const { row, released } = workers.applyWorker(issued, workerOnMove(t.state, to, { actor: "user", via: "start", chatId: opts.chatId }), { kind: "button", request }, now, { keepOthers: opts.reserved });
        const undo = { taskId: t.id, request, ...prev, prevWorker: { id: t.worker_chat_id, at: t.worker_chat_at, request: t.request_number }, prevWaits: { endedAt: t.waits_ended_at, ids: waitIdsOf(t) }, eventIds: moved.eventIds };
        const cancel = cancelPlanOf(t, row, { actor: "user" });
        return { row, request, undo, cancel: cancel && opts.reserved ? { ...cancel, reservedAt: now } : cancel, released };
      },
      "immediate",
    );
    // 頼んだチャットを作業を頼まれたチャットから外したほかのタスクは、送れなくても戻さない（そのチャットは、このタスクを頼まれたので）
    workers.announce(released);
    return started;
  }

  /** 頼むボタンで移したあと、チャットを始められたら止まった作業を取り消し（startMove の cancel）、控えと SSE を反映する */
  async function finishStartMove(project: Project, row: TaskRow, cancel: StoppedWorkPlan | null = null): Promise<void> {
    stopped.cancel(cancel);
    await s.afterTaskChange(project, row, { chats: true });
  }

  /**
   * 頼むボタンで移したのを取り消した行（もうその依頼でなければ null。待つところがないので、ほかの書き込みと 1 つのトランザクションにできる。控えと知らせは呼ぶ側が出す）。
   * 移す前の状態へ戻し、足した記録・実装の作業場所・作業を頼まれたチャットといまの依頼の番号を戻す（出した番号は戻さない）。その間にほかで移した・
   * ほかのチャットに頼み直した（［続ける］は前後の状態が同じなので、依頼の番号も見る）なら何もしない。戻すチャットが、その間にほかのタスクの作業を
   * 頼まれた・ほかのタスクにつながった・別のプロジェクトへ移った・消えたなら、空にする（このタスクの作業をしないチャットで、ロックしないため）。
   * 入ったときに作った・確定したステップのリストと完了条件の印・修正の記録は残す（空のリストと記録は次に入ったときに使い回し、確定と印は書き換えを止めない記録なので）
   */
  function undoStartMove(project: Project, number: number, undo: StartMoveUndo): TaskRow | null {
    return tx(
      s.db,
      () => {
        const t = s.tasks.get(project.id, number);
        if (!t || t.id !== undo.taskId || t.request_number !== undo.request || t.state !== undo.to) return null;
        const { id, at, request } = undo.prevWorker;
        const taken = id !== null && (!freeFor(id, t) || s.tasks.workedBy([id]).some((o) => o.id !== t.id));
        const worker = taken ? { id: null, at: null, request: null } : { id, at, request };
        s.records.events.removeByIds(t.id, undo.eventIds);
        const { endedAt, ids } = undo.prevWaits;
        // 戻すのは、実装を始めて消えた分だけ（ほかの移しでは消さないので、空なら送っている間に人が開いて消したもの）
        const keepsWaits = startsImpl(undo.from, undo.to, "start") && endedAt !== null && t.waits_ended_at === null && waitIdsOf(t).join() === ids.join();
        return s.tasks.update(t.id, {
          state: undo.from,
          state_changed_at: undo.prevChangedAt,
          ...(undo.prevImplWorkplace ? { impl_workplace_kind: undo.prevImplWorkplace.kind, impl_worktree_path: undo.prevImplWorkplace.worktree_path } : {}),
          worker_chat_id: worker.id,
          worker_chat_at: worker.at,
          request_number: worker.request,
          ...(keepsWaits ? { waits_ended_at: endedAt } : {}),
        });
      },
      "immediate",
    );
  }

  /** チャットの起動や送信に失敗したとき、頼むボタンで移したのを取り消す */
  async function rollbackStartMove(project: Project, number: number, undo: StartMoveUndo): Promise<void> {
    await s.afterTaskChange(project, undoStartMove(project, number, undo) ?? s.require(project, number), { chats: true });
  }

  /** 予約を取りやめたとき（行を消すのと同じトランザクションの中で呼ぶ）: 頼む前へ戻し、ポップオーバーの内容も戻す。もうその依頼でなければ何もしない */
  function cancelReserved(project: Project, number: number, { kind, undo, draft }: ReservedRequest): void {
    const row = undoStartMove(project, number, undo);
    if (!row) return;
    if (draft) s.startDrafts.put(row.id, kind, draft);
    void s.afterTaskChange(project, row, { chats: true });
  }

  return { checkAsk, startMove, finishStartMove, undoStartMove, rollbackStartMove, cancelReserved };
}
