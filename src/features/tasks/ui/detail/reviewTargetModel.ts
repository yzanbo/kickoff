// タスク詳細の［実装後レビューを頼む］と実装後レビュー中の［続ける］の送信先候補・初期選択・［実装の作業場所をここにする］・新しいチャットの作業場所の計算
import type { Chat } from "@shared/chat/types";
import { folderName } from "@shared/chat/workplaceBoundaries";
import { isUsableWorktree, type GitWorktree } from "@shared/foundation/workplace";
import type { StartTarget, TaskChatMove } from "@shared/tasks/startDraft";
import { implWorkplaceUnavailableMessage, matchesImplWorkplace, workplaceOfChat, type ImplWorkplaceResolution, type TaskWorkplace } from "@shared/tasks/workplace";
import { ancestorsOf, byActive } from "@/features/chat/ui";
import { chatMoveOf, moveNoteOf, placedAt, taskWorktreeLabel, type StartPlan } from "./taskStartModel";

/** レビュー先候補 1 件の表示・選択可否情報 */
export interface ReviewChatCandidate {
  chat: Chat;
  workplaceLabel: string;
  disabled: boolean;
  disabledReason: string | null;
  /**
   * ［実装の作業場所をここにする］で記録する作業場所（作業場所が違う・記録を確かめられないために選べない行で、このチャットの作業場所が本体か、
   * いまあって使えるワークツリーのとき。ほかは null でボタンを出さない）
   */
  implHere: TaskWorkplace | null;
}

/** 行のチャットのワークツリーが見つからない（消した・片付けられる）ときの理由（記録しても確かめられないので、［実装の作業場所をここにする］は出さない） */
const CHAT_WORKTREE_MISSING = "このチャットのワークツリーが見つかりません";

/** チャットの作業場所が、いまあって使えるか（本体は使える。ワークツリーは一覧にあって使えるもの。一覧を読んでいる間は分からないので null） */
function usableChatWorkplace(chat: Pick<Chat, "worktree_path">, worktrees: readonly GitWorktree[] | undefined): boolean | null {
  if (chat.worktree_path === null) return true;
  if (worktrees === undefined) return null;
  const found = worktrees.find((w) => w.path === chat.worktree_path && !w.main);
  return found !== undefined && isUsableWorktree(found);
}

/** チャットが動いている作業場所の表示ラベル（本体 / フォルダ名 · ブランチ名） */
export function chatWorkplaceLabel(chat: Pick<Chat, "worktree_path" | "branch">, worktrees: readonly GitWorktree[] | undefined): string {
  if (chat.worktree_path === null) return "本体";
  const wt = worktrees?.find((w) => w.path === chat.worktree_path);
  if (wt) return taskWorktreeLabel(wt);
  return chat.branch ? `${folderName(chat.worktree_path)} · ${chat.branch}` : folderName(chat.worktree_path);
}

/** 継承元（最も近い非 inherited の祖先）が同じタスクの直結チャットかどうか（file チャットとその子孫を除外する） */
function isDirectOriginChat(chat: Chat, taskNumber: number, allById: ReadonlyMap<number, Chat>): boolean {
  if (chat.archived_at !== null) return false;
  if (chat.task?.number !== taskNumber) return false;
  if (chat.task.link === "file" || chat.note_path !== null) return false;
  if (chat.task.link === "direct") return true;
  const origin = ancestorsOf(chat, (id) => allById.get(id)).findLast((a) => a.task?.link !== "inherited");
  return origin !== undefined && origin.task?.number === taskNumber && origin.task.link === "direct" && origin.note_path === null;
}

/**
 * レビューの送信先に表示する既存チャット候補（最後に動いた順）。
 * 同じタスクの直結チャットおよび直結由来の inherited 子・孫チャットを含み、アーカイブ済み・別タスク・file チャットとその子孫を除く。
 * 実装した作業場所と異なるチャットは選択不可・理由付きで返し、記録を確かめられないときはどの行も選べない（理由は上の知らせ）。
 * 選べない行には、そのチャットの作業場所を記録して選べるようにする［実装の作業場所をここにする］を添える（ワークツリーが見つからないチャットは除く）。
 * 作業場所を移す予約（moves）があるチャットは、移す先で見る（頼んだレビューは、移った先で動くため。まだ移っていないので、記録は書き換えさせない）
 */
export function reviewChatCandidatesOf(
  chats: readonly Chat[],
  taskNumber: number,
  impl: ImplWorkplaceResolution,
  worktrees: readonly GitWorktree[] | undefined,
  moves: readonly TaskChatMove[] = [],
): ReviewChatCandidate[] {
  const allById = new Map(chats.map((c) => [c.id, c]));
  return chats
    .filter((c) => isDirectOriginChat(c, taskNumber, allById))
    .sort(byActive)
    .map((chat) => {
      const move = chatMoveOf(moves, chat.id);
      const workplaceLabel = move ? moveNoteOf(move) : chatWorkplaceLabel(chat, worktrees);
      if (impl.kind !== "unavailable" && matchesImplWorkplace(placedAt(chat, move), impl)) return { chat, workplaceLabel, disabled: false, disabledReason: null, implHere: null };
      const usable = move ? null : usableChatWorkplace(chat, worktrees);
      const differs = impl.kind === "unavailable" ? null : "実装した作業場所と異なるため選べません";
      return {
        chat,
        workplaceLabel,
        disabled: true,
        disabledReason: usable === false ? CHAT_WORKTREE_MISSING : differs,
        implHere: usable === true ? workplaceOfChat(chat) : null,
      };
    });
}

/** レビューの初期選択・再解決（選んでいた候補が有効ならそれ、無効・除外なら選べる先頭、なければ新しいチャット） */
export function reviewTargetOf(picked: StartTarget | null, candidates: readonly ReviewChatCandidate[]): StartTarget {
  if (picked === "new") return "new";
  if (picked !== null && candidates.some((c) => c.chat.id === picked && !c.disabled)) return picked;
  return candidates.find((c) => !c.disabled)?.chat.id ?? "new";
}

/** 記録を確かめられないときに、新しいチャットで選べる作業場所 1 つ（value は本体なら "main"、ワークツリーならそのフォルダ。label はワークツリーの名前） */
export interface ReviewPlaceOption {
  value: string;
  label: string | null;
  workplace: TaskWorkplace;
}

/**
 * レビューを「新しいチャットで始める」ときの作業場所。確かめられるとき（impl）は実装した作業場所で始める（label は行に添える名前）。
 * 確かめられないとき（pick）は、理由（reason）を出し、本体か、いまあって使えるワークツリー（options）から選ぶ。選んだ作業場所を実装の作業場所として
 * 記録してから始める（片付けでワークツリーを消したあとにも、再レビューを頼めるように）。初めの選び（initial）は、選べるワークツリーがないと分かれば本体、
 * ほかは選ぶまでなし（記録する作業場所なので、人が選ぶ）
 */
export type ReviewNewChatWorkplace =
  | { kind: "impl"; worktreePath: string | null; label: string }
  | { kind: "pick"; reason: string; options: ReviewPlaceOption[]; initial: string | null };

/** 実装作業場所から、新しいレビュー用チャットの作業場所（確かめられなければ選べる作業場所）を求める */
export function reviewNewChatWorkplaceOf(impl: ImplWorkplaceResolution, worktrees: readonly GitWorktree[] | undefined): ReviewNewChatWorkplace {
  if (impl.kind === "unavailable") {
    const usable = (worktrees ?? []).filter((w) => !w.main && isUsableWorktree(w));
    const options: ReviewPlaceOption[] = [
      ...usable.map((w) => ({ value: w.path, label: taskWorktreeLabel(w), workplace: { kind: "worktree" as const, worktree_path: w.path } })),
      { value: "main", label: null, workplace: { kind: "main", worktree_path: null } },
    ];
    return { kind: "pick", reason: implWorkplaceUnavailableMessage(impl.reason), options, initial: worktrees !== undefined && usable.length === 0 ? "main" : null };
  }
  if (impl.kind === "main") return { kind: "impl", worktreePath: null, label: "本体" };
  const found = worktrees?.find((w) => w.path === impl.worktree_path);
  const label = found ? taskWorktreeLabel(found) : impl.branch ? `${folderName(impl.worktree_path)} · ${impl.branch}` : folderName(impl.worktree_path);
  return { kind: "impl", worktreePath: impl.worktree_path, label };
}

/** 確かめられないときに選んでいる作業場所（選んだものがもう選べなければ初めの選び。なければ null） */
export function reviewPlaceOf(w: ReviewNewChatWorkplace, picked: string | null): ReviewPlaceOption | null {
  if (w.kind !== "pick") return null;
  return w.options.find((o) => o.value === picked) ?? w.options.find((o) => o.value === w.initial) ?? null;
}

/**
 * レビューを始める手順と、頼む前に記録する実装の作業場所（record。確かめられないときに新しいチャットで選んだ作業場所。ほかは null）。
 * 頼む文が空・確かめられないのに作業場所を選んでいなければ始められない（null）。いまあるチャットは、選べる行だけが target に来る（reviewTargetOf）
 */
export function reviewPlanOf(target: StartTarget, text: string, w: ReviewNewChatWorkplace, picked: string | null): { plan: StartPlan; record: TaskWorkplace | null } | null {
  const body = text.trim();
  if (body === "") return null;
  if (target !== "new") return { plan: { kind: "existing", chatId: target, text: body, newWorktree: null, worktreePath: null }, record: null };
  if (w.kind === "impl") return { plan: { kind: "new_chat", text: body, newWorktree: null, worktreePath: w.worktreePath }, record: null };
  const place = reviewPlaceOf(w, picked);
  return place === null ? null : { plan: { kind: "new_chat", text: body, newWorktree: null, worktreePath: place.workplace.worktree_path }, record: place.workplace };
}
