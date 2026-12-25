// 止まった作業の取り消しの純粋な決まり: 青の状態で作業を頼まれたチャットが入れ替わった・人か外の AI が青の状態から移したときに、前の作業を頼まれたチャットと
// その子孫の止まった作業（通信の待ち・使用枠の待ち・再開しますかの確かめのカード・起動したときの作業を続けますかの確かめ）を、一続きの作業ごとに取り消すかを決める。
// あとで自動で再開して、2 つの AI が同じ作業をしないため。人の番の状態からの移し・頼むボタンでは取り消さない（このタスクの作業でない再開（相談など）まで止めないため）
import { isAiTurnState, type TaskState } from "@shared/chat/chatTask";
import type { WorkChain } from "@shared/chat/types";
import type { TaskRow } from "./db/tasks";

/** 移した・書き込んだのはだれか（AI は、作業を頼まれたチャットかその子孫か） */
export type CancelBy = { actor: "user" } | { actor: "ai"; underWorker: boolean };

/** 移す前と後のタスク（決まりが読む項目だけ） */
export type PlanTask = Pick<TaskRow, "id" | "number" | "state" | "worker_chat_id" | "worker_chat_at">;

/** 取り消す相手を決めるのに要るもの（移す前のタスクから。トランザクションの中で作り、確定したあとで取り消す） */
export interface StoppedWorkPlan {
  taskId: number;
  number: number;
  /** 前の作業を頼まれたチャットと、そのチャットになった時刻 */
  worker: number;
  workerAt: string | null;
  /** 人が状態を移したときの移した先（前の作業を頼まれたチャットと取り消したチャットの次の実行に一度だけ添える。ほかは null） */
  note: TaskState | null;
  /** 予約して頼んだ時刻（取り消すのは送るとき。このあとに始まった、このタスクの印のない作業は、代わったチャットに頼んだほかの作業なので残す。予約でなければ省く） */
  reservedAt?: string;
  /** 取り消さないチャット（新しく作業を頼まれたチャット。いま頼んだ依頼まで止めないため。なければ null） */
  except: number | null;
  /** 送らずに外れた予約のぶんを取り消すとき、いまの作業を頼まれたチャット（その止まった作業は、いまの依頼のものなので残す。ほかでは省く） */
  keep?: number | null;
}

/**
 * 止まった作業を取り消すか（取り消さなければ null）。移す前が青の状態で、作業を頼まれたチャットがあるときだけ見る:
 * 人が状態を移した（どの道でも）・作業を頼まれたチャットがほかのチャットに入れ替わった（［続ける］でほかのチャットを選んだ・
 * ほかのチャットの AI の移しと作業の書き込み）・外の AI が状態を移した。作業を頼まれたチャットとその子孫の AI が移したとき・作業を頼まれたチャットが
 * 空になっただけ（送信待ちからいまの依頼を消した）では取り消さない
 */
export function cancelPlanOf(before: PlanTask, after: PlanTask, by: CancelBy): StoppedWorkPlan | null {
  if (!isAiTurnState(before.state) || before.worker_chat_id === null) return null;
  const moved = after.state !== before.state;
  const replaced = after.worker_chat_id !== null && after.worker_chat_id !== before.worker_chat_id;
  const plan = { taskId: before.id, number: before.number, worker: before.worker_chat_id, workerAt: before.worker_chat_at, except: replaced ? after.worker_chat_id : null };
  if (by.actor === "user" && moved) return { ...plan, note: after.state };
  return replaced || (by.actor === "ai" && !by.underWorker && moved) ? { ...plan, note: null } : null;
}

/**
 * 予約が送られずに外れた（依頼が古くなった）とき、遅らせていた取り消しで、いま取り消すもの（task = いまのタスク。消したなら undefined）。
 * 前の作業を頼まれたチャットへ頼み直していれば、その止まった作業はいまの依頼のものなので null。知らせは、もう過ぎた移しの文なので添えない
 */
export const droppedPlanOf = (plan: StoppedWorkPlan, task: Pick<PlanTask, "worker_chat_id"> | undefined): StoppedWorkPlan | null =>
  task?.worker_chat_id === plan.worker ? null : { ...plan, note: null, keep: task?.worker_chat_id ?? null };

/** 取り消さない側の一続きの作業か: 作業を頼まれたチャットになった時刻より前か、予約して頼んだ時刻よりあとに始まり、このタスクの印のないもの（分からない・時刻が同じなら取り消す側） */
const keptChain = (chain: WorkChain | null, { workerAt, reservedAt }: Pick<StoppedWorkPlan, "workerAt" | "reservedAt">, marked: ReadonlySet<string>): boolean =>
  chain !== null && !marked.has(chain.id) && ((workerAt !== null && chain.started_at < workerAt) || (reservedAt !== undefined && chain.started_at > reservedAt));

/** 前の作業を頼まれたチャットとその子孫の 1 件 */
export interface FamilyChat {
  id: number;
  /** 親のチャット（作業を頼まれたチャットの親は家系の外なので見ない） */
  parentId: number | null;
  /** 止まった作業（止まっていなければ null。chain は止まった作業の一続きの作業で、分からなければ null） */
  stopped: { chain: WorkChain | null } | null;
  /** AI が create_chat で作ったチャットの、作ったほうの一続きの作業（人が作った・分からなければ null） */
  creatorChain: WorkChain | null;
}

/**
 * 取り消すチャット（ID の昇順）。取り消さないのは、前のチャットが作業を頼まれたチャットになった時刻（workerAt）より前に始まった一続きの作業で、
 * その中で AI がこのタスクの青の状態へ移したことも作業の書き込みをしたこともない（marked にない）ものだけ（ボタンの依頼が送信待ちのあいだにしていた、
 * ほかの作業など。子孫も同じに見る）。ただし AI が一続きの作業の中で create_chat で作った子チャット（その下に AI が作った孫も）は、作ったほうの
 * 一続きの作業が取り消す側なら、始まった時によらず取り消す（頼まれたチャットになる前に子チャットへ渡した作業を残さないため）。
 * 一続きの作業が分からないもの・時刻が同じものは、頼まれる前とは言えないので取り消す。予約して頼んだあとに始まった、印のない作業も残す（reservedAt）
 */
export function chatsToCancel(family: readonly FamilyChat[], plan: Pick<StoppedWorkPlan, "workerAt" | "reservedAt" | "except" | "keep">, marked: ReadonlySet<string>): number[] {
  const byId = new Map(family.map((c) => [c.id, c]));
  const kept = (chain: WorkChain | null): boolean => keptChain(chain, plan, marked);
  // 作ったほうの一続きの作業が取り消す側か（作ったほうのチャットも AI が作ったものなら、そのチャットの作業はどれも取り消す側）
  const createdOnCancelSide = (c: FamilyChat): boolean => {
    const parent = c.parentId === null ? undefined : byId.get(c.parentId);
    if (c.creatorChain === null || parent === undefined) return false;
    return !kept(c.creatorChain) || createdOnCancelSide(parent);
  };
  return family
    .filter((c) => c.id !== plan.except && c.id !== plan.keep && c.stopped !== null && (!kept(c.stopped.chain) || createdOnCancelSide(c)))
    .map((c) => c.id)
    .sort((a, b) => a - b);
}

/**
 * 人が青の状態から移したときに、次の実行に一度だけ移した知らせを添えるチャット（ID の昇順）: 取り消したチャットと、前の作業を頼まれたチャット。
 * 前の作業を頼まれたチャットは、作業を終えて止まっていても添える（ロック中は人が移せないので、人が移したときはいつも止まっている。続きを頼まれるのもこのチャット）。
 * ただし最後の一続きの作業（workerChain）が取り消さない側（頼まれる前に始まった、ほかの作業）なら、このタスクの作業をしていないので添えない
 */
export function chatsToNote(
  cancelled: readonly number[],
  plan: Pick<StoppedWorkPlan, "worker" | "workerAt" | "reservedAt">,
  workerChain: WorkChain | null,
  marked: ReadonlySet<string>,
): number[] {
  const worker = keptChain(workerChain, plan, marked) ? [] : [plan.worker];
  return [...new Set([...cancelled, ...worker])].sort((a, b) => a - b);
}
