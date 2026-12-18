// タスクの状態変更とレビューの回・直す指摘の ☑ の原子的な更新（DB トランザクション内で確定し、控えと通知は確定後に更新する）。
// 状態を移すのは moveInTx の 1 か所で、入ったときに起きることは stateEntry.ts（どの移し方でも同じ。移しても何も消さない）。
// レビュー中から抜けるのは「終えて確認にする」と「中断して戻す」だけ（人は flow.ts の reviewExitBlockReason、AI は reviewRoundModel.ts の reviewLeaveOf）
import type { Project } from "@shared/projects/types";
import { TASK_STATE_LABELS, type TaskState } from "@shared/chat/chatTask";
import { checkedFixIdsOf, NO_FIX_CHECKS } from "@shared/tasks/findings";
import { moveBlockReason, proposalApplies, reviewExitBlockReason } from "@shared/tasks/flow";
import { TASK_PROMPT_KIND_LABELS, type TaskPromptKind } from "@shared/tasks/prompts";
import { reviewFallbackBackOf, reviewingSideOf } from "@shared/tasks/reviews";
import { isFixButton, startButtonOf } from "@shared/tasks/startButtons";
import type { Actor, TaskMoveVia } from "@shared/tasks/types";
import { IMPL_WORK_STATES, implWorkplacePatch, type TaskWorkplace, type TaskWorkplaceKind } from "@shared/tasks/workplace";
import type { Clock } from "@/foundation/core/clock";
import { tx } from "@/foundation/core/db/tx";
import { Conflict, Invalid } from "@/foundation/core/errors";
import { requireWorktree } from "@/foundation/core/workplace/worktrees";
import type { TaskRow } from "./db/tasks";
import { AI_REVIEW_NOT_STARTED, reviewBackOf, reviewLeaveOf, type ReviewLeave } from "./reviewRoundModel";
import type { TaskService } from "./service";
import { enterState, type StateEntry } from "./stateEntry";

/** 状態変更の追加引数（押している最中の確かめ・人が移す道・取消理由（省ける）・実装の作業場所） */
export interface SetStateOptions {
  except?: number;
  /** 人が移す道（PATCH の via。頼むルートは start。AI のツールと、確かめを押して移すときは省く） */
  via?: TaskMoveVia;
  reason?: string | null;
  implWorkplace?: TaskWorkplace | null;
}

/** 頼むボタンで移したのを取り消すときに戻すもの（移す前と後の状態・前の状態になった時刻・前の実装の作業場所・足した記録） */
export interface StartMoveUndo {
  from: TaskState;
  to: TaskState;
  prevChangedAt: string;
  prevImplWorkplace: { kind: TaskWorkplaceKind | null; worktree_path: string | null };
  eventIds: number[];
}

/** そのボタンで頼めないときの文（画面の古い状態で押した・ほかで状態が変わった） */
export const cannotAskWith = (state: TaskState, kind: TaskPromptKind): string => `${TASK_STATE_LABELS[state]}のタスクには「${TASK_PROMPT_KIND_LABELS[kind]}」で頼めません`;

const reasonOf = (reason?: string | null): string | null => reason?.trim() || null;

export function createStateEdits(s: TaskService, clock: Pick<Clock, "iso">) {
  const staleProposals = (row: TaskRow, except?: number): void =>
    void s.records.proposals.staleWhere({ taskId: row.id }, (p) => p.id !== except && !proposalApplies(p.payload, { task: row, candidate: null }));

  /**
   * 状態を移す（トランザクションの中で呼ぶ）。入ったときに起きること（stateEntry）を当て、状態の記録を残し、合わなくなった確かめを「済んでいます」にする。
   * 足した記録も返す（頼むボタンで移したのを取り消すときに消す）
   */
  function moveInTx(t: TaskRow, to: TaskState, e: Omit<StateEntry, "from">, except?: number) {
    const entered = enterState(s, t, to, { ...e, from: t.state });
    const row = s.tasks.update(t.id, { state: to, state_changed_at: e.now, ...entered.patch });
    const moved = s.records.events.add(t.id, e.actor, { kind: "state", from: t.state, to, reason: e.reason });
    staleProposals(row, except);
    return { row, eventIds: [moved] };
  }

  /**
   * レビュー中から移すときの抜け方（レビュー中でない・同じ状態なら null）。人のメニュー・元に戻すなど移し方の印のある操作は決まりに合わなければ断る。
   * AI と、移し方の印のない操作（確かめを押したとき）は移す先で決め、回が始まる前に確認へ移すのは断る
   */
  function reviewLeave(t: TaskRow, to: TaskState, actor: Actor, via: TaskMoveVia | undefined): ReviewLeave | null {
    const side = reviewingSideOf(t.state);
    if (side === null || to === t.state) return null;
    const started = s.reviews.startedReview(t.id, side) !== undefined;
    const back = reviewBackOf(s.records.events.stateChanges(t.id).at(-1), t.state) ?? reviewFallbackBackOf(side);
    const blocked = actor === "user" && via !== undefined ? reviewExitBlockReason(t.state, to, via, { started, back }) : null;
    if (blocked !== null) throw new Invalid(blocked);
    const leave = reviewLeaveOf(t.state, to, started, back, actor === "user" && via === "undo");
    if (leave?.kind === "not_started") throw new Invalid(AI_REVIEW_NOT_STARTED);
    return leave;
  }

  /** 人が移せるかを、何も変える前に確かめる（名前の変更と一緒に頼まれたとき、半分だけ変えないため。setState も同じ決まりで断る） */
  function checkMove(project: Project, number: number, to: TaskState, via: TaskMoveVia): void {
    const blocked = moveBlockReason(to, via);
    if (blocked !== null) throw new Invalid(blocked);
    reviewLeave(s.require(project, number), to, "user", via);
  }

  /**
   * 状態を変える（人も AI も、どの状態からどの状態へも移せる。flow.ts）。人がメニュー・ドラッグで AI の番（青）の状態へ入るのは断る（moveBlockReason）。
   * レビュー開始・完了・直す指摘の ☑ と修正の記録・ステップのリストは同じ IMMEDIATE トランザクションで記録し、
   * 既に同じ状態なら冪等に何もしない（同時操作や完了の再試行でレビュー回数を二重に増やさない）
   */
  async function setState(project: Project, number: number, to: TaskState, actor: Actor, opts: SetStateOptions = {}): Promise<TaskRow> {
    // いまの状態によらない決まりなので、もうその状態にいても断る（移し方を取り違えた呼び出しを、何もせずに通さないため）
    const blocked = actor === "user" && opts.via !== undefined ? moveBlockReason(to, opts.via) : null;
    if (blocked !== null) throw new Invalid(blocked);
    const result = tx(
      s.db,
      () => {
        const t = s.require(project, number);
        if (t.state === to) {
          if (IMPL_WORK_STATES.includes(to) && opts.implWorkplace) {
            const patch = implWorkplacePatch(opts.implWorkplace);
            if (t.impl_workplace_kind !== patch.impl_workplace_kind || t.impl_worktree_path !== patch.impl_worktree_path) {
              const updated = s.tasks.update(t.id, patch);
              return { row: updated, changed: false, notify: true };
            }
          }
          return { row: t, changed: false, notify: false };
        }
        const leave = reviewLeave(t, to, actor, opts.via);
        // 取消の理由は省ける。取消にするときは、書いた理由（なければなし）にする
        const reason = to === "cancelled" ? reasonOf(opts.reason) : null;
        const entry = { actor, now: clock.iso(), reason, via: opts.via, implWorkplace: opts.implWorkplace };
        if (leave?.kind !== "interrupt") return { row: moveInTx(t, to, entry, opts.except).row, changed: true, notify: true };
        // 中断して入る前の状態へ戻してから移す（状態の履歴に 2 行。行き先が戻る先なら 1 行）。回は中断中にして、次に始めるときに見ていたものを比べる。
        // 戻すのは元に戻すのと同じなので、戻る先が修正の状態でも ☑ を付けず、修正の記録も作らない
        const side = reviewingSideOf(t.state);
        const open = side === null ? undefined : s.reviews.startedReview(t.id, side);
        if (open) s.reviews.setStatus(open.id, "interrupted");
        const back = moveInTx(t, leave.back, { ...entry, reason: null, via: "undo" }, opts.except).row;
        return { row: leave.then === null ? back : moveInTx(back, leave.then, entry, opts.except).row, changed: true, notify: true };
      },
      "immediate",
    );
    if (result.notify) await s.afterTaskChange(project, result.row, { chats: result.changed });
    return result.row;
  }

  /**
   * 実装の作業場所を、頼んだチャットの作業場所で記録・更新する（実装・直しのステップ作成と作業中だけ。［実行する］・［実装後レビュー指摘を直す］・
   * 実装中と実装後レビュー修正中の［続ける］で頼んだとき。silent 時は控えと通知を出さない）
   */
  async function recordImplWorkplace(project: Project, number: number, workplace: TaskWorkplace, opts: { silent?: boolean } = {}): Promise<void> {
    const t = s.require(project, number);
    if (!IMPL_WORK_STATES.includes(t.state)) return;
    const patch = implWorkplacePatch(workplace);
    if (t.impl_workplace_kind === patch.impl_workplace_kind && t.impl_worktree_path === patch.impl_worktree_path) return;
    const row = s.tasks.update(t.id, patch);
    if (!opts.silent) await s.afterTaskChange(project, row);
  }

  /**
   * 人が実装の作業場所の記録を書き換える（実装後レビューの頼む先の［実装の作業場所をここにする］と、記録を確かめられないときに新しいチャットで選んだ作業場所）。
   * 記録と実際の作業場所がずれたのを人が直すので、状態を問わず書き換える（頼むボタンの recordImplWorkplace は実装・直しの状態だけ）。
   * ワークツリーは、このプロジェクトのいまあって使えるものだけ（ほかは 400、フォルダがなければ 404。requireWorktree）。本体のパスは本体として記録する
   */
  async function setImplWorkplace(project: Project, number: number, workplace: TaskWorkplace): Promise<void> {
    s.require(project, number);
    const found = workplace.kind === "worktree" ? await requireWorktree(project.repo_path, workplace.worktree_path ?? undefined) : null;
    const patch = implWorkplacePatch(found && !found.main ? { kind: "worktree", worktree_path: found.path } : { kind: "main", worktree_path: null });
    // ワークツリーの一覧を読んでいる間に変わっていることがあるので、読み直してから比べる
    const t = s.require(project, number);
    if (t.impl_workplace_kind === patch.impl_workplace_kind && t.impl_worktree_path === patch.impl_worktree_path) return;
    await s.afterTaskChange(project, s.tasks.update(t.id, patch));
  }

  /**
   * 頼むボタン（移す先のあるもの）で、チャットを始める前に状態を移す（DB だけを原子的に書き、チャットを始められたら finishStartMove で控えと知らせを出し、
   * 始められなければ rollbackStartMove で戻す）。いまの状態にそのボタンがなければ断る。直すボタンは、直す範囲の ☑ が 0 件なら移さずに断る
   * （直すのは ☑ の付いた指摘だけ。チャットで頼まれたときの自動の ☑ は、入るときの決まりのまま）。入ったときに起きることは setState と同じ
   */
  function startMove(project: Project, number: number, kind: TaskPromptKind, actor: Actor, implWorkplace?: TaskWorkplace | null): { row: TaskRow; undo: StartMoveUndo } {
    return tx(
      s.db,
      () => {
        const t = s.require(project, number);
        const to = startButtonOf(t.state, kind)?.moveTo ?? null;
        if (to === null) throw new Conflict(cannotAskWith(t.state, kind));
        if (isFixButton(t.state, kind) && checkedFixIdsOf(t.state, s.reviews.listFindings(t.id)).length === 0) throw new Conflict(NO_FIX_CHECKS);
        const prev = { from: t.state, to, prevChangedAt: t.state_changed_at, prevImplWorkplace: { kind: t.impl_workplace_kind, worktree_path: t.impl_worktree_path } };
        const moved = moveInTx(t, to, { actor, now: clock.iso(), reason: null, via: "start", implWorkplace });
        return { row: moved.row, undo: { ...prev, eventIds: moved.eventIds } };
      },
      "immediate",
    );
  }

  /** 頼むボタンで移したあと、チャットを始められたら控えと SSE を反映する */
  async function finishStartMove(project: Project, row: TaskRow): Promise<void> {
    await s.afterTaskChange(project, row, { chats: true });
  }

  /**
   * チャットの起動や送信に失敗したとき、頼むボタンで移したのを取り消す（移す前の状態へ戻し、足した記録・実装の作業場所を戻す。その間にほかで移していれば何もしない）。
   * 入ったときに作った・確定したステップのリストと完了条件の印・修正の記録は残す（空のリストと記録は次に入ったときに使い回し、確定と印は書き換えを止めない記録なので）
   */
  async function rollbackStartMove(project: Project, number: number, undo: StartMoveUndo): Promise<void> {
    const row = tx(
      s.db,
      () => {
        const t = s.require(project, number);
        if (t.state !== undo.to) return t;
        s.records.events.removeByIds(t.id, undo.eventIds);
        return s.tasks.update(t.id, {
          state: undo.from,
          state_changed_at: undo.prevChangedAt,
          impl_workplace_kind: undo.prevImplWorkplace.kind,
          impl_worktree_path: undo.prevImplWorkplace.worktree_path,
        });
      },
      "immediate",
    );
    await s.afterTaskChange(project, row, { chats: true });
  }

  return { setState, checkMove, recordImplWorkplace, setImplWorkplace, startMove, finishStartMove, rollbackStartMove };
}
