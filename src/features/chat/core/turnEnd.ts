// 作業の終わりに行う予約の入れ物（ワークツリーの片付け・作業場所の移動・アーカイブ・削除）。予約するのは持ち主の機能（worktrees・workplaceMove・chat のツール）で、
// 入れ物は順番と時を決めるだけ（メモリだけ。Kickoff を終えたら消える）。作業が終わったら送信待ちを先に止め（pauseQueue）、order の順に行う:
// - 最後まで終わった作業でだけ行う予約（when: completed = 作業場所の移動）があれば、段階 settling（作業中のまま）でそこまでを行い、済んだら settled で続ける
// - そのほか（when: any）は、作業していないに戻ってから行う。wait を返したものは、どれかのチャットが作業していないに戻るたびにもう一度試す
import type { WorkplaceMoveReservation } from "@shared/chat/chatLive";
import type { Clock } from "@/foundation/core/clock";
import { Conflict } from "@/foundation/core/errors";
import { LINGERING_SETTLE_MS } from "@/foundation/core/feature";
import type { Log } from "@/foundation/core/kernel";
import type { ChatRuns } from "@/features/chat/core/run/chatRuns";
import type { RunEvent } from "@/features/chat/core/run/machine/types";

export const TURN_END_KINDS = ["finish_worktree", "move_workplace", "archive_chat", "delete_chat"] as const;
export type TurnEndKind = (typeof TURN_END_KINDS)[number];

/** 作業の終わりに行う予約 */
export interface TurnEndTask {
  kind: TurnEndKind;
  /** 同じ種類の予約を見分ける（同じ種類・同じ key の予約は置き換える。省けば種類ごとに 1 つ） */
  key?: string;
  /** 行う順（片付け 10 → 移動 20 → アーカイブ・削除 30） */
  order: number;
  /** 画面と AI に見せる呼び名 */
  label: string;
  /** 止めた・失敗した作業でも行うか（移動は completed、片付け・アーカイブ・削除は any） */
  when: "completed" | "any";
  /** 作業が終わったら、行う前に送信待ちを止める */
  pauseQueue: boolean;
  /** 行う（wait = まだ行えない。ほかのチャットが作業していないに戻ったらもう一度）。done = 先に行った同じチャットの予約の種類・
   * current = いまも行ってよいか（予約し直した・取り消した・終了に入ったなら false。待ちを挟んだあと、戻せないことをする前に見る。false を受けたら行わずに返す）・
   * commit = current と同じ答えを返し、よければ、このあとの取り消しを断る（取り消せる予約が、戻せないことをする直前に呼ぶ。呼ばないと、取り消したと答えたのに行ってしまう） */
  run(ctx: { done: readonly TurnEndKind[]; current(): boolean; commit(): boolean }): Promise<"done" | "wait">;
  /** 行わなかったときのお知らせ（when が合わなかった） */
  skipped?(): string;
  /** 利用者が取り消したことを AI に伝える文 */
  cancelled?(): string;
  /** 片付けるフォルダ（ほかの予約・利用者の移動が見る） */
  folder?: string;
  /** 作業中の様子に出す作業場所の移動の予約 */
  shown?: WorkplaceMoveReservation;
}

export interface TurnEndDeps {
  runs: ChatRuns;
  dispatch(chatId: number, event: RunEvent): void;
  chatExists(chatId: number): boolean;
  /** チャットに残すお知らせ */
  notice(chatId: number, message: string): void;
  clock: Pick<Clock, "sleep">;
  log?: Pick<Log, "warn">;
}

const sameTask = (a: TurnEndTask, b: TurnEndTask) => a.kind === b.kind && (a.key ?? "") === (b.key ?? "");

export class TurnEndTasks {
  private readonly tasks = new Map<number, TurnEndTask[]>();
  /** 行っている途中のチャット（同じチャットの予約を並べて行わない） */
  private readonly running = new Set<number>();
  /** 行っている途中の予約と、その済んだあとの続き（終わるときに待つ） */
  private readonly working = new Set<Promise<void>>();
  /** もう戻せないところまで進めた予約（取り消せない） */
  private readonly committed = new WeakSet<TurnEndTask>();
  /** 段階 settling で、待つ予約が済むのを待っているチャット */
  private readonly settling = new Set<number>();
  /** 済んだ予約の種類（作業の終わりごと。あとの予約が先に何をしたかを見る） */
  private readonly done = new Map<number, TurnEndKind[]>();
  private retrying = false;
  /** 終了に入った（stop） */
  private stopped = false;

  constructor(private readonly deps: TurnEndDeps) {}

  /** 予約する（同じ予約は置き換える）。作業していないチャットの予約は、すぐ試す */
  reserve(chatId: number, task: TurnEndTask) {
    const list = (this.tasks.get(chatId) ?? []).filter((t) => !sameTask(t, task));
    this.tasks.set(chatId, [...list, task].sort((a, b) => a.order - b.order));
    this.show(chatId);
    if (!this.deps.runs.peek(chatId)?.busy) this.retry();
  }

  /** 取り消す（取り消した予約。なければ null。もう戻せないところまで進めていれば 409） */
  cancel(chatId: number, kind: TurnEndKind): TurnEndTask | null {
    const list = this.tasks.get(chatId) ?? [];
    const task = list.find((t) => t.kind === kind) ?? null;
    if (task && this.committed.has(task)) throw new Conflict("もう始めているので、取り消せません（済むまで待ってください）");
    if (task) this.remove(chatId, task);
    return task;
  }

  has(chatId: number, kind?: TurnEndKind): boolean {
    return (this.tasks.get(chatId) ?? []).some((t) => kind === undefined || t.kind === kind);
  }

  /** 最後まで終わった作業でだけ行う予約があるか（あれば作業の終わりは段階 settling で行う） */
  hasSettling(chatId: number): boolean {
    return (this.tasks.get(chatId) ?? []).some((t) => t.when === "completed");
  }

  /** 予約で片付けるフォルダ */
  reservedFolders(): Set<string> {
    return new Set([...this.tasks.values()].flat().flatMap((t) => (t.folder ? [t.folder] : [])));
  }

  /** 1 回の実行が終わった（turn_ended より前）: 送信待ちを先に止める予約があれば止める */
  turnEnded(chatId: number) {
    this.done.delete(chatId);
    if ((this.tasks.get(chatId) ?? []).some((t) => t.pauseQueue)) this.deps.dispatch(chatId, { type: "queue", commands: [{ op: "set_paused", paused: true }] });
  }

  /** 段階 settling（最後まで終わった作業）: 最後まで終わった作業でだけ行う予約までを順に行い、済んだら settled で続ける */
  settle(chatId: number) {
    this.settling.add(chatId);
    this.track(this.runSettling(chatId));
  }

  /** 止めた・失敗した作業: 最後まで終わった作業でだけ行う予約は行わずに消し（notice ならお知らせ）、ほかは作業していないに戻ってから行う */
  drop(chatId: number, notice: boolean) {
    for (const task of (this.tasks.get(chatId) ?? []).filter((t) => t.when === "completed")) {
      this.remove(chatId, task);
      const text = task.skipped?.();
      if (notice && text) this.deps.notice(chatId, text);
    }
    this.retry();
  }

  /** チャットを消したとき */
  forget(chatId: number) {
    this.tasks.delete(chatId);
    this.settling.delete(chatId);
    this.done.delete(chatId);
  }

  /**
   * 終了に入ったら、まだ始めていない予約を行わない（終わるのを待つ仕事を数えたあとに片付けを始めると、待たずに途中で切れる）。行っている途中のものには、current で伝わる。
   * まだ移していないチャットは作業中のまま残す（進めると、送信待ちの指示が移す前の作業場所で動く。次の起動で再開を確かめる）。途中で移し終えたチャットは、
   * 作業を終えたことにする（残すと、済んだ作業が次の起動で「途中で止まった」と出る）
   */
  stop() {
    this.stopped = true;
  }

  /** 行っている途中の予約の数（待っているだけのものは数えない） */
  count(): number {
    return this.working.size;
  }

  /** 終了に入り、行っている途中の予約が済む（作業を終えたことにする）まで、上限まで待つ（途中で切れると、移し終えたチャットが作業中のまま残る・移しかけで終わる） */
  async stopAndWait(limitMs = LINGERING_SETTLE_MS): Promise<void> {
    this.stop();
    if (this.count() === 0) return;
    const over = new AbortController();
    const all = async () => {
      while (this.count() > 0) await Promise.allSettled([...this.working]);
    };
    await Promise.race([all(), this.deps.clock.sleep(limitMs, over.signal).catch(() => {})]);
    over.abort();
  }

  private track(work: Promise<void>) {
    this.working.add(work);
    void work.finally(() => this.working.delete(work));
  }

  /** どれかのチャットが作業していないに戻った・ワークツリーの後片付けが済んだ: 待っている予約をもう一度試す（出来事を回し終えてから） */
  retry() {
    if (this.retrying || this.stopped) return;
    this.retrying = true;
    queueMicrotask(() => {
      this.retrying = false;
      for (const chatId of [...this.tasks.keys()]) {
        if (this.settling.has(chatId)) this.track(this.runSettling(chatId));
        else if (!this.deps.runs.peek(chatId)?.busy) this.track(this.runRest(chatId));
      }
    });
  }

  private show(chatId: number) {
    const shown = (this.tasks.get(chatId) ?? []).find((t) => t.shown)?.shown ?? null;
    if (shown || this.deps.runs.peek(chatId)) this.deps.runs.get(chatId).setWorkplaceMove(shown);
  }

  private remove(chatId: number, task: TurnEndTask) {
    const list = (this.tasks.get(chatId) ?? []).filter((t) => t !== task);
    if (list.length > 0) this.tasks.set(chatId, list);
    else this.tasks.delete(chatId);
    this.show(chatId);
  }

  /** 予約を順に行う（wait が返ったらそこで止める）。all = もう行うものがない・any = 1 つでも済ませた */
  private async runInOrder(chatId: number, upTo: number): Promise<{ all: boolean; any: boolean }> {
    if (this.running.has(chatId)) return { all: false, any: false };
    this.running.add(chatId);
    let any = false;
    try {
      for (;;) {
        if (!this.deps.chatExists(chatId)) {
          this.forget(chatId);
          return { all: true, any };
        }
        const task = (this.tasks.get(chatId) ?? []).find((t) => t.order <= upTo);
        if (!task) return { all: true, any };
        if (this.stopped) return { all: false, any };
        const kept = () => (this.tasks.get(chatId) ?? []).includes(task);
        // 終了に入ったので行わないよう伝えた（済んだと答えても、行ってはいない）
        let refused = false;
        const current = () => {
          if (this.stopped) refused = true;
          return !this.stopped && kept();
        };
        let result: "done" | "wait" = "done";
        try {
          const commit = () => {
            const ok = current();
            if (ok) this.committed.add(task);
            return ok;
          };
          result = await task.run({ done: this.done.get(chatId) ?? [], current, commit });
        } catch (e) {
          this.deps.log?.warn("作業の終わりの予約が失敗しました", e);
        }
        // 行っている間に置き換わった・取り消されたなら、続けて新しいほうを見る（その間の retry は、行っている途中なので飛ばされている）
        if (!kept()) continue;
        if (refused || result === "wait") {
          this.committed.delete(task);
          return { all: false, any };
        }
        this.remove(chatId, task);
        any = true;
        this.done.set(chatId, [...(this.done.get(chatId) ?? []), task.kind]);
      }
    } finally {
      this.running.delete(chatId);
    }
  }

  private async runSettling(chatId: number) {
    const last = Math.max(...(this.tasks.get(chatId) ?? []).filter((t) => t.when === "completed").map((t) => t.order), -Infinity);
    if (!(await this.runInOrder(chatId, last)).all) return;
    if (!this.settling.delete(chatId)) return;
    if (this.deps.runs.peek(chatId)) this.deps.dispatch(chatId, { type: "settled", closing: this.stopped });
    this.retry();
  }

  private async runRest(chatId: number) {
    const { any } = await this.runInOrder(chatId, Infinity);
    // 行っている間に作業の終わりを迎えていれば、その予約を続ける。ほかの待つ予約は、1 つでも済ませたときだけ試し直す（何も変わらないのに試し直すと、待つ予約どうしが休みなく呼び合う）
    if (any || this.settling.has(chatId)) this.retry();
  }
}
