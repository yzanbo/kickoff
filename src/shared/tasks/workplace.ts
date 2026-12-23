// タスクの「実装した作業場所」の解決と照合（記録済みの検証・未記録の過去タスクの補完・レビュー先との一致判定）と、AI が状態を移したときの記録の決まり。
// UI・コアの両方で同じ判定を使う（画面専用の直結ワークツリー推定 taskWorktreeOf とは別に、アーカイブ済み直結チャットや片付け印まで厳密に扱う）
import { TASK_STATES, type TaskState } from "@shared/chat/chatTask";
import type { Chat } from "@shared/chat/types";
import { isUsableWorktree, type GitWorktree } from "@shared/foundation/workplace";
import { isStepsWrittenMove } from "./flow";
import { workListOf } from "./steps";

/** 実装した作業場所の種類（main = プロジェクト本体・worktree = ワークツリー） */
export const TASK_WORKPLACE_KINDS = ["main", "worktree"] as const;
export type TaskWorkplaceKind = (typeof TASK_WORKPLACE_KINDS)[number];

/** 実装した作業場所の指定・記録の形 */
export interface TaskWorkplace {
  kind: TaskWorkplaceKind;
  worktree_path: string | null;
}

/** 実装した作業場所を確認できない理由（利用不可 = ワークツリー消失/prunable/folder_missing、片付け済み = 完了後の本体戻り、判定不能 = 直結なし） */
export type ImplWorkplaceUnavailableReason = "missing_worktree" | "finished" | "unknown";

/** 実装した作業場所の解決結果（recorded = タスク DB に明示記録された場所か、過去タスクの補完か） */
export type ImplWorkplaceResolution =
  | { kind: "main"; recorded: boolean }
  | { kind: "worktree"; worktree_path: string; branch: string | null; recorded: boolean }
  | { kind: "unavailable"; reason: ImplWorkplaceUnavailableReason; worktree_path: string | null; recorded: boolean };

/** 確認できない理由の詳細メッセージ（タスク詳細・送信直前チェックの保留理由で共通利用する） */
export function implWorkplaceUnavailableMessage(reason: ImplWorkplaceUnavailableReason): string {
  switch (reason) {
    case "missing_worktree":
      return "実装したワークツリーが見つからないか利用できない状態です";
    case "finished":
      return "実装したワークツリーが片付け済みのため作業場所を確認できません";
    case "unknown":
      return "直結チャットがないため実装した作業場所を確認できません";
  }
}

/** チャットの現在地から作業場所の値を作る */
export function workplaceOfChat(chat: Pick<Chat, "worktree_path">): TaskWorkplace {
  return chat.worktree_path ? { kind: "worktree", worktree_path: chat.worktree_path } : { kind: "main", worktree_path: null };
}

/** TaskRow 更新用の列パッチへ変換する（main 時は worktree_path を必ず null にそろえる） */
export function implWorkplacePatch(wp: TaskWorkplace): { impl_workplace_kind: TaskWorkplaceKind; impl_worktree_path: string | null } {
  return { impl_workplace_kind: wp.kind, impl_worktree_path: wp.kind === "worktree" ? wp.worktree_path : null };
}

/** 直結チャット候補から参照する最小項目 */
export type LegacyWorkplaceChat = Pick<Chat, "id" | "worktree_path" | "active_at" | "finished_worktree_branch">;

const findWorktree = (worktrees: readonly GitWorktree[], worktreePath: string): GitWorktree | undefined =>
  worktrees.find((w) => w.path === worktreePath && !w.main);

/** DB に記録済みの実装作業場所を現在のワークツリー一覧と照合する */
export function resolveRecordedImplWorkplace(
  recorded: { kind: TaskWorkplaceKind; worktree_path: string | null },
  worktrees: readonly GitWorktree[],
): ImplWorkplaceResolution {
  if (recorded.kind === "main") return { kind: "main", recorded: true };
  if (recorded.worktree_path === null) {
    return { kind: "unavailable", reason: "missing_worktree", worktree_path: null, recorded: true };
  }
  const found = findWorktree(worktrees, recorded.worktree_path);
  if (found && isUsableWorktree(found)) {
    return { kind: "worktree", worktree_path: found.path, branch: found.branch, recorded: true };
  }
  return { kind: "unavailable", reason: "missing_worktree", worktree_path: recorded.worktree_path, recorded: true };
}

/**
 * 未記録の過去タスク向け補完（アーカイブ済み直結チャットも含める）。
 * 1) worktree_path ありの直結チャットで最直近のものがあれば、そのワークツリーの有効性を確認
 * 2) なければ最直近の直結チャットにワークツリー片付け印（finished_worktree_branch または直近 workplace_moved が worktree_finished）があれば片付け済み、なければ本体
 * 3) 直結チャットが 0 件なら判定不能
 */
export function inferLegacyImplWorkplace(input: {
  directChats: readonly LegacyWorkplaceChat[];
  worktrees: readonly GitWorktree[];
  latestMoveReasonOf: (chatId: number) => string | null;
}): ImplWorkplaceResolution {
  const sorted = [...input.directChats].sort((a, b) => b.active_at.localeCompare(a.active_at) || b.id - a.id);
  const wtChat = sorted.find((c) => c.worktree_path !== null);
  if (wtChat && wtChat.worktree_path !== null) {
    const found = findWorktree(input.worktrees, wtChat.worktree_path);
    if (found && isUsableWorktree(found)) {
      return { kind: "worktree", worktree_path: found.path, branch: found.branch, recorded: false };
    }
    return { kind: "unavailable", reason: "missing_worktree", worktree_path: wtChat.worktree_path, recorded: false };
  }
  const latest = sorted[0];
  if (!latest) return { kind: "unavailable", reason: "unknown", worktree_path: null, recorded: false };
  const finished = latest.finished_worktree_branch !== null || input.latestMoveReasonOf(latest.id) === "worktree_finished";
  if (finished) return { kind: "unavailable", reason: "finished", worktree_path: null, recorded: false };
  return { kind: "main", recorded: false };
}

/** タスクの記録状態に応じて実装作業場所を解決する（記録済みなら検証、未記録なら過去タスク補完） */
export function resolveImplWorkplace(input: {
  recorded: { impl_workplace_kind: TaskWorkplaceKind | null; impl_worktree_path: string | null };
  directChats: readonly LegacyWorkplaceChat[];
  worktrees: readonly GitWorktree[];
  latestMoveReasonOf: (chatId: number) => string | null;
}): ImplWorkplaceResolution {
  if (input.recorded.impl_workplace_kind !== null) {
    return resolveRecordedImplWorkplace(
      { kind: input.recorded.impl_workplace_kind, worktree_path: input.recorded.impl_worktree_path },
      input.worktrees,
    );
  }
  return inferLegacyImplWorkplace(input);
}

/** チャットが実装した作業場所と同じ場所にいるか */
export function matchesImplWorkplace(chat: Pick<Chat, "worktree_path">, impl: ImplWorkplaceResolution): boolean {
  if (impl.kind === "main") return chat.worktree_path === null;
  if (impl.kind === "worktree") return chat.worktree_path === impl.worktree_path;
  return false;
}

/** 実装の作業場所を、頼んだ・移したチャットの作業場所で記録する状態（作業のリストを持つ状態 = 実装・直しのステップ作成と作業中） */
export const IMPL_WORK_STATES: readonly TaskState[] = TASK_STATES.filter((s) => workListOf(s) !== null);

/**
 * AI が状態を移したときに記録する実装の作業場所（記録しなければ null）。chat は AI のチャットの作業場所（ほかのプロジェクトのチャットなら null で、
 * そのタスクの作業場所ではないので記録しない）、recorded はいまの記録を確かめた結果（記録がなければ null。過去のタスクの補完は使わない）。
 * ステップ作成を通って作業中へ入ったとき（実装ステップ作成 → 実装中・実装後レビュー修正ステップ作成 → 実装後レビュー修正中）は、そのチャットで
 * 実装・直しをするので上書きする。ほかの状態から直接入ったとき（「実装中に戻して」など）は記録を残す（状態を移しても何も消さない決まりに合わせる。
 * 本体で相談していたチャットに頼んだだけで記録が本体に変わると、実装したワークツリーのチャットに実装後レビューを頼めなくなるため）。
 * 記録がない・確かめられない（記録したワークツリーを消したなど）ときは、記録がないのと同じに扱い、AI のチャットの作業場所を記録する
 */
export function aiImplWorkplaceOf(move: { from: TaskState; to: TaskState }, chat: TaskWorkplace | null, recorded: ImplWorkplaceResolution | null): TaskWorkplace | null {
  if (chat === null || move.from === move.to || !IMPL_WORK_STATES.includes(move.to)) return null;
  if (isStepsWrittenMove(move.from, move.to)) return chat;
  return recorded === null || recorded.kind === "unavailable" ? chat : null;
}

/**
 * AI が実装を始める・続ける状態へ移したとき、前の実装がそのチャットと違うワークツリーにあれば、そのフォルダ（なければ null）。AI は、進める前に
 * そこへ移るかを利用者に聞く（聞かずに進めると、前の実装がない場所で作り直してしまうため）。chat・recorded は aiImplWorkplaceOf と同じ。
 * ステップを書き終えて実装中へ進んだときは、書く前に聞いてあるので当てない。直しの状態も当てない
 */
export function implElsewhereOf(move: { from: TaskState; to: TaskState }, chat: TaskWorkplace | null, recorded: ImplWorkplaceResolution | null): string | null {
  if (chat === null || recorded?.kind !== "worktree" || !recorded.recorded) return null;
  if (move.from === move.to || workListOf(move.to)?.kind !== "impl" || isStepsWrittenMove(move.from, move.to)) return null;
  return chat.worktree_path === recorded.worktree_path ? null : recorded.worktree_path;
}
