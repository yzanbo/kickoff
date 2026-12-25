// 殻の受け手のうち、作業場所を移してから送る予約: 用意を動かす・途中で止める・作りかけを片付ける・予約する・始める・やめる。
// いつ動くかは純粋な machine/reservation.ts・reservationEvents.ts が決め、どう用意して移すかは登録された ReservedMover が決める
import { newMessage, type Outbox } from "@shared/chat/outbox";
import { localRef } from "@shared/foundation/worktreeBase";
import { isMoveRow, isUnplaced, newReservation, newWorktreeLabel, reservedRowOf, type MoveReservation, type ReservedPlace, type ReservedRow, type ReserveMoveBody, type StatusBefore } from "@shared/chat/reservation";
import type { MessageMarks } from "@shared/chat/chatEvent";
import type { Attachment, Chat, QueuedMessage, QueueGateMeta } from "@shared/chat/types";
import type { RunOptionsPatch } from "@shared/settings/types";
import type { PlannedMove, ReservedMover, ReservedStop } from "@/features/chat/core/reservedMover";
import type { TurnEndTasks } from "@/features/chat/core/turnEnd";
import { UNPLACED_NOTE } from "@/features/chat/core/run/machine/reservation";
import type { Effect, ReservedGone } from "@/features/chat/core/run/machine/types";
import { tx } from "@/foundation/core/db/tx";
import { writeAndNotify } from "@/foundation/core/db/writeAndNotify";
import { Conflict } from "@/foundation/core/errors";
import { settleWork } from "@/foundation/core/lingering";
import { requireMover, reservedWork } from "./reservedWork";
import { leavesEmptyChat, returnDraft } from "./returnDraft";
import type { RunShell } from "./shell";

/** 予約のあとに送る指示（移すだけなら渡さない） */
export interface ReservedMessage {
  text: string;
  options?: RunOptionsPatch;
  attachments?: Attachment[];
  marks?: MessageMarks;
  gate?: QueueGateMeta;
}

export type ReservedEffect = Extract<Effect, { do: "run_reserved" | "abort_reserved" | "clean_reserved" | "reserved_failed" | "reserved_gone" | "restore_status" }>;

/** 用意しているところ・片付けているところ */
interface Job {
  abort: AbortController;
  work: Promise<void>;
}

export function reservations(shell: RunShell, turnEnds: Pick<TurnEndTasks, "has" | "cancel">) {
  const { runs } = shell;
  const { store } = shell.deps;
  const jobs = new Map<number, Job>();
  const failedFns = new Set<(chatId: number) => void>();
  /** 終了に入った（新しい用意を始めない） */
  let closing = false;

  /** そのチャットの予約（送っているところの行も。読み込んでいないチャットは保存した箱で見る） */
  const rowOf = (chatId: number): ReservedRow | null => {
    const run = runs.peek(chatId)?.run;
    if (!run) return reservedRowOf(store.outbox.get(chatId)?.later ?? []);
    return reservedRowOf(run.outbox.later) ?? (run.sending && isMoveRow(run.sending.item) ? run.sending.item : null);
  };

  /** 裏で行う（出来事を回し終えてから始める = 行を保存したあと） */
  const begin = (chatId: number, fn: (signal: AbortSignal) => Promise<void>) => {
    const abort = new AbortController();
    const work = Promise.resolve()
      .then(() => fn(abort.signal))
      .catch((e: unknown) => (shell.deps.log ?? console).warn("作業場所を移す予約の処理が失敗しました", e))
      .finally(() => void (jobs.get(chatId) === job && jobs.delete(chatId)));
    const job: Job = { abort, work };
    jobs.set(chatId, job);
  };

  const statusOf = (chatId: number): StatusBefore => {
    const chat = store.chats.get(chatId);
    const status = runs.peek(chatId)?.endStatus ?? chat?.status ?? "completed";
    return { status: status === "running" ? "completed" : status, error: chat?.error ?? null, failure_handling: chat?.failure_handling ?? null };
  };

  const { make, clean } = reservedWork(shell, { rowOf, statusOf, closing: () => closing });

  /** 予約を足せるか（待ちを挟まずに、足す直前にも見る） */
  const requireReservable = (chatId: number) => {
    if (rowOf(chatId)) throw new Conflict("このチャットには、作業場所を移す予約がもうあります。済むのを待つか、やめてから予約してください");
    if (turnEnds.has(chatId, "move_workplace")) throw new Conflict("AI が、作業が終わったら別の作業場所へ移る予約をしています。先に、その予約を取り消してください");
  };

  /** AI が、この作業が終わったら行うと決めていたアーカイブ・削除をやめる（残すと、作業の終わりに送信待ちを止め、断られたあとも予約が動かない） */
  const dropRemovals = (chatId: number) => {
    for (const [kind, action] of [["archive_chat", "アーカイブ"], ["delete_chat", "削除"]] as const) {
      while (turnEnds.has(chatId, kind)) {
        turnEnds.cancel(chatId, kind);
        store.events.add(chatId, { type: "notice", message: `作業場所を移す予約が入ったので、AI が頼んでいた${action}は行いません` });
      }
    }
  };

  /** ほかの予約が、同じ名前のワークツリーを作ろうとしていないか（macOS のフォルダは大文字・小文字を分けない） */
  const requireFreeName = (to: ReservedPlace, own: number | null) => {
    if (to.kind !== "new" || to.path === null) return;
    const folder = to.path.toLowerCase();
    const taken = store.outbox.reservations().some(({ chatId, row }) => chatId !== own && row.move.to.kind === "new" && row.move.stage !== "moved" && row.move.to.path?.toLowerCase() === folder);
    if (taken) throw new Conflict(`「${to.branch}」は、ほかの予約で使っています。別の名前にしてください`);
  };

  /** まだ移っていない予約のすべて（読み込んでいないチャットのものも） */
  const waitingRows = () => store.outbox.reservations().flatMap(({ chatId, row: { move } }) => (move.stage === "moved" ? [] : [{ chatId, move }]));

  const requireProject = (chat: Chat) => {
    const project = store.projects.get(chat.project_id);
    if (!project) throw new Conflict("プロジェクトが見つかりません");
    return project;
  };

  /** 予約の行を足す（確かめ済みの移す先で。手が空いていれば、すぐ用意に入る）。newChat = 新しいチャットの初めの作業場所 */
  const addReserved = (chatId: number, planned: PlannedMove, message: ReservedMessage | null, newChat: Pick<MoveReservation, "from_draft"> | null = null): QueuedMessage => {
    requireReservable(chatId);
    requireFreeName(planned.to, chatId);
    const row = newMessage(shell.outboxEnv(), message?.text ?? "", message?.options ?? {}, message?.attachments ?? [], message?.marks ?? {}, message?.gate);
    const item: ReservedRow = { ...row, move: newReservation({ ...planned, ...newChat, new_chat: newChat !== null, move_only: message === null }) };
    dropRemovals(chatId);
    shell.run(chatId, { type: "reserve", item });
    return item;
  };

  /** 空のまま残った新しいチャットをゴミ箱へ入れる（作業中の状態ごと捨てるので、出来事を回し終えてから） */
  const discardEmpty = (chatId: number) =>
    begin(chatId, async () => {
      const chat = store.chats.get(chatId);
      if (chat) shell.deps.chatRemover?.removeByUser("delete", chat);
    });

  /** 用意と片付けが済むのを待つ（片付けのあとに、空のチャットを捨てる仕事が続くことがある） */
  const jobsDone = async (chatId: number) => {
    for (let job = jobs.get(chatId); job; job = jobs.get(chatId)) await job.work;
  };

  /** 新しいチャットの初めの作業場所へ、まだ移り終えていないか */
  const unplaced = (chatId: number) => isUnplaced(runs.peek(chatId)?.outbox.later ?? store.outbox.get(chatId)?.later ?? []);

  return {
    /** step の命令を実行する（shellEffects.ts から） */
    run(chatId: number, effect: ReservedEffect): void {
      if (effect.do === "run_reserved") {
        // 終了に入っていれば始めない（段階は「用意に入った」のまま残り、次の起動で人に聞く）
        if (closing) return;
        // 自分で移すことを選んだ: 止まった作業の再開の段取りをやめる（移した先で、前の場所の続きを頼まない）
        shell.dispatch(chatId, { type: "forget_recovery" });
        begin(chatId, async (signal) => {
          const end = await make(chatId, effect.item, signal);
          if (end && store.chats.get(chatId)) shell.dispatch(chatId, { type: "reserved_ended", id: effect.item.id, end });
        });
      } else if (effect.do === "abort_reserved") {
        jobs.get(chatId)?.abort.abort("cancel" satisfies ReservedStop);
      } else if (effect.do === "clean_reserved") {
        begin(chatId, () => clean(chatId, effect));
      } else if (effect.do === "reserved_failed") {
        store.chats.update(chatId, { status: "failed", error: effect.message, failure_handling: null });
        for (const fn of failedFns) fn(chatId);
      } else if (effect.do === "reserved_gone") {
        if (leavesEmptyChat(store.events, chatId, effect.gone, runs.get(chatId).outbox)) discardEmpty(chatId);
      } else {
        // 間に別の作業が終わっていれば、その結果を消さない
        const chat = store.chats.get(chatId);
        if (chat?.status === "failed" && chat.error === effect.error) store.chats.update(chatId, effect.before);
      }
    },

    /**
     * 予約の行が消えるときの保存: 行を外した箱 box と、画面へ戻す文・印を登録した機能の戻し（タスクを押す前に戻す）を 1 つのトランザクションで書く
     * （分けると、間で終了したときに、戻したうえに予約も残る）。印の戻しの失敗は記録だけして、行は外す
     */
    commitGone(chatId: number, gone: ReservedGone, box: Outbox, commit: () => void): void {
      const { bus, log } = shell.deps;
      const { item, why } = gone;
      const write = () => {
        commit();
        returnDraft(store, chatId, gone, box);
        const gate = item.gate ? shell.queueGateOf(item.gate.kind) : undefined;
        if (!gate?.onCancelled) return;
        try {
          tx(store.db, () => gate.onCancelled?.(item, why));
        } catch (e) {
          (log ?? console).warn(`取りやめた予約を元に戻せませんでした（チャット ${chatId}）`, e);
        }
      };
      if (bus) writeAndNotify({ db: store.db, bus }, write);
      else tx(store.db, write);
    },

    /** 失敗の印を付ける前の、チャットの様子（送る直前に、移した先がなくなっていたとき） */
    statusOf,

    /** 用意に失敗したのを聞く（通知。やめる関数を返す） */
    onReservationFailed(fn: (chatId: number) => void): () => void {
      failedFns.add(fn);
      return () => void failedFns.delete(fn);
    },

    reservationOf: rowOf,

    /** 予約が使うブランチ（元に選んだものと、取り出す・作りかけのもの。まだ移っていない予約だけ） */
    rowBases: (): { chatId: number; ref: string }[] =>
      waitingRows().flatMap(({ chatId, move: { to, work } }) => [...(to.base?.kind === "branch" ? [{ chatId, ref: to.base.ref }] : []), ...(to.kind === "new" && to.branch !== null && (work !== null || to.base?.kind === "checkout") ? [{ chatId, ref: localRef(to.branch) }] : [])]),

    /** 元に選んだブランチの名前が変わったら、予約も新しい名前にする */
    renameRowBase(chatId: number, from: string, to: string): void {
      const row = rowOf(chatId);
      if (row?.move.to.base?.kind !== "branch" || row.move.to.base.ref !== from) return;
      const base = { kind: "branch", ref: to } as const;
      shell.dispatch(chatId, { type: "reserved_progress", id: row.id, patch: { to: { ...row.move.to, base, label: newWorktreeLabel(row.move.to.branch ?? "", base) } } });
    },

    plannedFolders: () => waitingRows().flatMap(({ chatId, move }) => (move.to.path === null ? [] : [{ chatId, folder: move.to.path, newBranch: move.to.kind === "new" ? move.to.branch : null }])),

    /** 移す先を確かめる（新しいチャットを作る前にも。作ってから断らないため） */
    async planMove(chat: Chat | null, project: Parameters<ReservedMover["plan"]>[0], body: ReserveMoveBody): Promise<PlannedMove> {
      const planned = await requireMover(shell).plan(project, chat, body);
      requireFreeName(planned.to, chat?.id ?? null);
      return planned;
    },

    addReserved,

    /** いまあるチャットに予約する。message は確かめのあと、待ちを挟まずに呼ぶ（タスクの状態を移すなど、断られたあとに残ると困るものをここで行う） */
    async reserveMove(chatId: number, body: ReserveMoveBody, message: ((planned: PlannedMove) => ReservedMessage) | null): Promise<QueuedMessage> {
      const chat = shell.requireChat(chatId);
      requireReservable(chatId);
      const planned = await requireMover(shell).plan(requireProject(chat), chat, body);
      shell.requireChat(chatId);
      requireReservable(chatId);
      requireFreeName(planned.to, chatId);
      return addReserved(chatId, planned, message?.(planned) ?? null);
    },

    /** ［移って始める］［やり直す］［送る］（fix = 直した移す先） */
    async startReservation(chatId: number, id: string, { fix, confirmed = false }: { fix?: ReserveMoveBody; confirmed?: boolean } = {}): Promise<void> {
      const chat = shell.requireChat(chatId);
      const row = rowOf(chatId);
      let change: Partial<PlannedMove> | undefined;
      if (fix && row?.id === id) {
        const { to, from, carry } = await requireMover(shell).plan(requireProject(chat), row.move.new_chat ? null : chat, fix, row.move);
        requireFreeName(to, chatId);
        // 持っていくかを選び直したときだけ、いまの場所の変更を持っていく（名前だけを直したときに、選んだときと違う場所の変更を持っていかない）
        change = { to, carry, ...(row.move.fix === "carry" ? { from } : {}) };
      }
      await Promise.all(shell.run(chatId, { type: "reserved_start", id, confirmed, ...(change ? { change } : {}) }).started);
    },

    /** ［やめる］［送らずに外す］（作りかけの片付けは待たない） */
    cancelReservation(chatId: number, id: string): void {
      shell.requireChat(chatId);
      shell.run(chatId, { type: "reserved_cancel", id });
    },

    /** 頼んだときの依頼でなくなった予約を外す（印を登録した機能が、変わったのに気づいたとき。notice は会話に残す文。用意の途中なら、送る直前の照らし合わせに任せる） */
    dropOutdated(chatId: number, id: string, notice: string): void {
      if (rowOf(chatId)) shell.dispatch(chatId, { type: "reserved_stale", id, notice });
    },

    /** 残っている予約のすべて（読み込んでいないチャットのものと、移り終えてまだ送っていないものも） */
    allReservations: () => store.outbox.reservations(),

    /** チャットをしまう・消す・移す前に、予約を取り消して、片付けが済むのを待つ（取り消せなければ 409） */
    async cancelReservations(chatIds: readonly number[]): Promise<void> {
      const held = chatIds.flatMap((chatId) => {
        const row = rowOf(chatId);
        return row ? [{ chatId, row }] : [];
      });
      for (const { chatId, row } of held) if (row.move.wait !== "cancelling") shell.run(chatId, { type: "reserved_cancel", id: row.id });
      await Promise.all(held.map(({ chatId }) => jobsDone(chatId)));
      for (const { chatId } of held) {
        const left = rowOf(chatId);
        if (left) throw new Conflict(left.move.error ?? "作業場所を移す予約を取りやめられませんでした。チャットを開いて確かめてください");
      }
    },

    /** 予約が残っていれば 409（action は「アーカイブ」などの、できない操作の名前） */
    requireNoReservation(chatId: number, action: string): void {
      if (rowOf(chatId)) throw new Conflict(`作業場所を移す予約があるチャットは${action}できません。予約をやめてから行ってください`);
    },

    isUnplaced: unplaced,

    /** 新しいチャットの初めの作業場所へ、まだ移り終えていなければ 409（子チャット・分岐などを、用意の済んでいない本体で始めない） */
    requirePlaced(chatId: number): void {
      if (unplaced(chatId)) throw new Conflict(UNPLACED_NOTE);
    },

    /** 用意・片付けの途中の数（終わるときに待つ） */
    count: () => jobs.size,

    /** 終了に入る: 新しい用意を始めず、途中のものを片付けずに抜けさせる。会話を写し始めたものは、移り終えるのを待つ */
    close(): void {
      closing = true;
      for (const [chatId, { abort }] of jobs) {
        const phase = runs.peek(chatId)?.run.phase;
        if (phase?.kind === "preparing" && phase.locked) continue;
        abort.abort("shutdown" satisfies ReservedStop);
      }
    },

    async settle(limitMs?: number): Promise<void> {
      await settleWork(shell.deps.clock, { count: () => jobs.size, pending: () => [...jobs.values()].map((job) => job.work) }, limitMs);
    },
  };
}

export type Reservations = ReturnType<typeof reservations>;
