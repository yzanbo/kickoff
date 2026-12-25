// 作業を頼まれたチャットと、いまの依頼の番号の書き込み（決まりは workerModel.ts）。状態を移すのと同じトランザクションで決める applyWorker・頼むボタンの番号を出す
// issueRequest は startMoves.ts が使う。新しいチャットで頼んだあと・AI の作業の書き込みのあと・人が送信待ちから依頼を消したときの書き込みもここ。
// 作業を頼まれたチャットがほかのチャットに入れ替わったら、確定したあとで前のチャットとその子孫の止まった作業を取り消す（stoppedWork.ts）。
// 1 つのチャットが作業を頼まれるのは 1 つのタスクだけ（ほかのタスクの作業を頼まれたら、前のタスクからは外す。releaseWorkers）
import type { Project } from "@shared/projects/types";
import { isAiTurnState, type TaskState } from "@shared/chat/chatTask";
import { lockAskNotice } from "@shared/tasks/lock";
import type { Clock } from "@/foundation/core/clock";
import { tx } from "@/foundation/core/db/tx";
import { Conflict } from "@/foundation/core/errors";
import type { TaskRow } from "./db/tasks";
import type { TaskRequestMark } from "./requestMark";
import type { TaskService } from "./service";
import type { TaskStoppedWork } from "./stoppedWork";
import { cancelPlanOf } from "./stoppedWorkModel";
import { requestAfter, workerOnWorkWrite, type RequestCause, type WorkerChange } from "./workerModel";

/**
 * そのチャット（chatIds のどれか）が作業を頼まれたチャットのタスクのうち、which に当たるものから、作業を頼まれたチャットといまの依頼の番号を外す
 * （トランザクションの中でも外でも呼べる。つながりを外した・つなぎ替えた・ほかのプロジェクトへ移した・ほかのタスクの作業を頼まれたチャットになったとき。
 * そのチャットをほかの作業に使い続けても、前のタスクのロックと止まった作業の取り消しが効かないように）。チャットはほかの作業に使うので、止まった作業は取り消さない。
 * 外したタスクの行を返す（作業を頼まれたチャットは控えに入れないので、呼んだほうが確定したあとに知らせだけ出す）
 */
export function releaseWorkers(s: Pick<TaskService, "tasks">, chatIds: readonly number[], which: (t: TaskRow) => boolean): TaskRow[] {
  return s.tasks
    .workedBy(chatIds)
    .filter(which)
    .map((t) => s.tasks.update(t.id, { worker_chat_id: null, worker_chat_at: null, request_number: null }));
}

/** 作業を頼まれたチャットを決めた結果（row = 決めた行・released = そのチャットを作業を頼まれたチャットから外したほかのタスク） */
export interface AppliedWorker {
  row: TaskRow;
  released: TaskRow[];
}

/** 作業を頼まれたチャットにしようとした結果（claimed = そのチャットにした・kept = 替えなかった・left = その状態でなくなっていたので何もしなかった） */
export type ClaimResult = "claimed" | "kept" | "left";

export function createWorkerEdits(s: TaskService, clock: Pick<Clock, "iso">, stopped: TaskStoppedWork) {
  /**
   * 作業を頼まれたチャットと、いまの依頼の番号を決めた行（トランザクションの中で呼ぶ。同じチャットのままなら、そのチャットになった時刻も変えない。
   * 何も変わらなければ書かない）。ほかのタスクの作業を頼まれていたチャットなら、そのタスクからは外す（知らせは呼んだほうが確定したあとに出す）。
   * ただし、いまの依頼が、そのチャットで作業場所を移す予約として待っているタスクは外さない（外すと、待っている間に古い依頼になる）。
   * keepOthers = 予約して頼むとき: どのタスクからも外さない（いまはまだ、前のタスクの作業をしていることがある。外すのは、送るときの takeWorker）
   */
  const applyWorker = (t: TaskRow, change: WorkerChange, cause: RequestCause, now: string, { keepOthers = false }: { keepOthers?: boolean } = {}): AppliedWorker => {
    const id = change.kind === "set" ? change.chatId : change.kind === "clear" ? null : t.worker_chat_id;
    const request = requestAfter(t.request_number, t.worker_chat_id, id, cause);
    if (id === t.worker_chat_id && request === t.request_number) return { row: t, released: [] };
    const worker = id === t.worker_chat_id ? {} : { worker_chat_id: id, worker_chat_at: id === null ? null : now };
    const released = !keepOthers && id !== null && id !== t.worker_chat_id ? releaseWorkers(s, [id], (o) => o.id !== t.id && !s.locks.holdsReservation(o)) : [];
    return { row: s.tasks.update(t.id, { ...worker, request_number: request }), released };
  };

  /** ほかのタスクから外した知らせ（確定したあとに出す） */
  const announce = (released: readonly TaskRow[]): void => {
    for (const r of released) s.changedRow(r);
  };

  /** 頼むボタンの依頼の番号を出した行（トランザクションの中で呼ぶ。最後に出した番号を進めるだけで、いまの番号にはしない。番号は戻さない） */
  const issueRequest = (t: TaskRow): TaskRow => s.tasks.update(t.id, { last_request_number: t.last_request_number + 1 });

  /**
   * 新しいチャットで頼む前に、依頼の番号を出す（印に入れる。いまの番号にするのは、チャットを作ってつないだあとに移す・setWorker とき。
   * 作れなかったら、いまの番号にならないまま使われない）
   */
  function reserveRequest(project: Project, number: number): number {
    return tx(s.db, () => issueRequest(s.require(project, number)).last_request_number, "immediate");
  }

  /**
   * 新しいチャットで頼んだとき、作ってつないだチャットを作業を頼まれたチャットにし、request（その依頼の番号）をいまの番号にする（青の状態のときだけ。
   * 直すボタンと［続ける］。ほかのボタンは移すときに決まる）。ほかのチャットから入れ替えたら、前のチャットとその子孫の止まった作業を取り消す。
   * 入れ替える前に、このトランザクションの中でロックを見直し、前のチャットが動いていれば入れ替えずに断る（チャットを作っているあいだに、前のチャットの
   * 自動の再開が始まることがあるため。頼む前の確かめ checkAsk はチャットを作る前の 1 回だけ）。silent 時は控えと知らせを出さない（あとで finishStartMove が出す）
   */
  async function setWorker(project: Project, number: number, chatId: number, request: number, opts: { silent?: boolean } = {}): Promise<void> {
    const { row, cancel, released } = tx(s.db, () => {
      const t = s.require(project, number);
      if (!isAiTurnState(t.state)) return { row: t, cancel: null, released: [] };
      const lock = t.worker_chat_id === chatId ? null : s.locks.lockOf(t);
      if (lock !== null) throw new Conflict(lockAskNotice(lock));
      const next = applyWorker(t, { kind: "set", chatId }, { kind: "button", request }, clock.iso());
      return { row: next.row, cancel: cancelPlanOf(t, next.row, { actor: "user" }), released: next.released };
    }, "immediate");
    stopped.cancel(cancel);
    announce(released);
    if (!opts.silent) await s.afterTaskChange(project, row);
  }

  /**
   * AI が作業の書き込みをしたあと、その一続きの作業に印を付け、作業を頼まれたチャットを決める・入れ替える（青の状態だけ。workerOnWorkWrite）。
   * 入れ替えたら、いまの依頼の番号も消し、前のチャットとその子孫の止まった作業を取り消す。作業を頼まれたチャットは控えに入れないので、変わったときだけ知らせる。
   * only は、その状態のときだけ決める指定（承認を待つあいだに人がほかの青の状態へ移していたら、その作業を取らないように）
   */
  function claimWorker(project: Project, number: number, chatId: number, only?: TaskState): ClaimResult {
    const claimed = tx(s.db, () => {
      const t = s.require(project, number);
      if (!isAiTurnState(t.state) || (only !== undefined && t.state !== only)) return "left";
      stopped.mark(t.id, chatId);
      const underWorker = s.locks.underWorker(t, chatId);
      const next = applyWorker(t, workerOnWorkWrite(t.worker_chat_id, chatId, underWorker, s.locks.lockOf(t) !== null), { kind: "ai" }, clock.iso());
      return next.row === t ? "kept" : { cancel: cancelPlanOf(t, next.row, { actor: "ai", underWorker }), released: next.released };
    }, "immediate");
    if (typeof claimed === "string") return claimed;
    stopped.cancel(claimed.cancel);
    announce(claimed.released);
    s.changed(project, number);
    return "claimed";
  }

  /**
   * 依頼を送るとき: 頼んだチャットを、ほかのタスクの作業を頼まれたチャットから外す（予約して頼んだときと、予約の後ろに並んでいた依頼は、押したときには外していない。
   * そのチャットの送信待ちでまだ待っている、ほかのタスクの依頼は残す）。予約して頼んだなら、前の作業を頼まれたチャットの止まった作業も取り消す
   */
  function takeWorker({ task_id, reserved }: TaskRequestMark, chatId: number): void {
    const released = tx(s.db, () => releaseWorkers(s, [chatId], (o) => o.id !== task_id && !s.locks.requestWaits(o)), "immediate");
    stopped.cancel(reserved?.cancel ?? null);
    announce(released);
  }

  /**
   * 人が送信待ちから依頼を消したとき、それがいまの依頼（request がいまの番号と同じ）なら、作業を頼まれたチャットといまの番号を空にする（ロックが外れる。
   * 状態はそのまま）。古い依頼を消しても、いま作業しているチャットのロックは外さない。作業を頼まれたチャットは控えに入れないので、知らせだけ出す
   */
  function releaseRequest(project: Project, mark: { task_id: number; task_number: number; request_number: number }): void {
    const changed = tx(s.db, () => {
      const t = s.tasks.get(project.id, mark.task_number);
      // 前の行（消して取り込み直す前）の依頼は、番号が同じでも新しいタスクのいまの依頼ではない
      if (t === undefined || t.id !== mark.task_id || t.request_number !== mark.request_number) return false;
      s.tasks.update(t.id, { worker_chat_id: null, worker_chat_at: null, request_number: null });
      return true;
    }, "immediate");
    if (changed) s.changed(project, mark.task_number);
  }

  return { applyWorker, announce, issueRequest, reserveRequest, setWorker, claimWorker, takeWorker, releaseRequest };
}
