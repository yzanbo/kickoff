// 作業を頼まれたチャットと、いまの依頼の番号の書き込み（決まりは workerModel.ts）。状態を移すのと同じトランザクションで決める applyWorker・頼むボタンの番号を出す
// issueRequest は startMoves.ts が使う。新しいチャットで頼んだあと・AI の作業の書き込みのあと・人が送信待ちから依頼を消したときの書き込みもここ。
// 作業を頼まれたチャットがほかのチャットに入れ替わったら、確定したあとで前のチャットとその子孫の止まった作業を取り消す（stoppedWork.ts）
import type { Project } from "@shared/projects/types";
import { isAiTurnState } from "@shared/chat/chatTask";
import type { Clock } from "@/foundation/core/clock";
import { tx } from "@/foundation/core/db/tx";
import type { TaskRow } from "./db/tasks";
import type { TaskService } from "./service";
import type { TaskStoppedWork } from "./stoppedWork";
import { cancelPlanOf } from "./stoppedWorkModel";
import { requestAfter, workerOnWorkWrite, type RequestCause, type WorkerChange } from "./workerModel";

export function createWorkerEdits(s: TaskService, clock: Pick<Clock, "iso">, stopped: TaskStoppedWork) {
  /**
   * 作業を頼まれたチャットと、いまの依頼の番号を決めた行（トランザクションの中で呼ぶ。同じチャットのままなら、そのチャットになった時刻も変えない。
   * 何も変わらなければ書かない）
   */
  const applyWorker = (t: TaskRow, change: WorkerChange, cause: RequestCause, now: string): TaskRow => {
    const id = change.kind === "set" ? change.chatId : change.kind === "clear" ? null : t.worker_chat_id;
    const request = requestAfter(t.request_number, t.worker_chat_id, id, cause);
    if (id === t.worker_chat_id && request === t.request_number) return t;
    const worker = id === t.worker_chat_id ? {} : { worker_chat_id: id, worker_chat_at: id === null ? null : now };
    return s.tasks.update(t.id, { ...worker, request_number: request });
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
   * silent 時は控えと知らせを出さない（あとで finishStartMove が出す）
   */
  async function setWorker(project: Project, number: number, chatId: number, request: number, opts: { silent?: boolean } = {}): Promise<void> {
    const { row, cancel } = tx(s.db, () => {
      const t = s.require(project, number);
      if (!isAiTurnState(t.state)) return { row: t, cancel: null };
      const next = applyWorker(t, { kind: "set", chatId }, { kind: "button", request }, clock.iso());
      return { row: next, cancel: cancelPlanOf(t, next, { actor: "user" }) };
    }, "immediate");
    stopped.cancel(cancel);
    if (!opts.silent) await s.afterTaskChange(project, row);
  }

  /**
   * AI が作業の書き込みをしたあと、その一続きの作業に印を付け、作業を頼まれたチャットを決める・入れ替える（青の状態だけ。workerOnWorkWrite）。
   * 入れ替えたら、いまの依頼の番号も消し、前のチャットとその子孫の止まった作業を取り消す。作業を頼まれたチャットは控えに入れないので、変わったときだけ知らせる
   */
  function claimWorker(project: Project, number: number, chatId: number): void {
    const claimed = tx(s.db, () => {
      const t = s.require(project, number);
      if (!isAiTurnState(t.state)) return null;
      stopped.mark(t.id, chatId);
      const underWorker = s.locks.underWorker(t, chatId);
      const next = applyWorker(t, workerOnWorkWrite(t.worker_chat_id, chatId, underWorker, s.locks.lockOf(t) !== null), { kind: "ai" }, clock.iso());
      return next === t ? null : { cancel: cancelPlanOf(t, next, { actor: "ai", underWorker }) };
    }, "immediate");
    if (claimed === null) return;
    stopped.cancel(claimed.cancel);
    s.changed(project, number);
  }

  /**
   * 人が送信待ちから依頼を消したとき、それがいまの依頼（request がいまの番号と同じ）なら、作業を頼まれたチャットといまの番号を空にする（ロックが外れる。
   * 状態はそのまま）。古い依頼を消しても、いま作業しているチャットのロックは外さない。作業を頼まれたチャットは控えに入れないので、知らせだけ出す
   */
  function releaseRequest(project: Project, number: number, request: number): void {
    const changed = tx(s.db, () => {
      const t = s.tasks.get(project.id, number);
      if (t === undefined || t.request_number !== request) return false;
      s.tasks.update(t.id, { worker_chat_id: null, worker_chat_at: null, request_number: null });
      return true;
    }, "immediate");
    if (changed) s.changed(project, number);
  }

  return { applyWorker, issueRequest, reserveRequest, setWorker, claimWorker, releaseRequest };
}
