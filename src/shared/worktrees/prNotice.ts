// 片付けのダイアログ（Mac）・片付けのボトムシート（スマホ）で選ぶもの（ワークツリー・チャットの扱い）と、初めの値・注意の決め方（純粋な関数）
import { pinnedIncludedNote } from "@shared/chat/family";
import type { Chat } from "@shared/chat/types";
import { PR_STATE_LABELS, prStateOf } from "@shared/git/prState";
import type { WorktreePrNotice, WorktreeRemovalInfo } from "@shared/git/types";
import { TRASH_KEEP_DAYS } from "@shared/trash/types";
import { removalNotes, removalUnknown } from "./removal";

/** ワークツリーの扱い（both = ワークツリーとブランチを消す / worktree = ワークツリーだけ消す / keep = 残す。名前は削除の確認と同じ） */
export const PR_WORKTREE_ACTIONS = ["both", "worktree", "keep"] as const;
export type PrWorktreeAction = (typeof PR_WORKTREE_ACTIONS)[number];
export const PR_WORKTREE_ACTION_LABELS: Record<PrWorktreeAction, string> = { both: "ブランチも消す", worktree: "ワークツリーだけ消す", keep: "残す" };

/** そのワークツリーのチャット（子チャットも）の扱い */
export const PR_CHAT_ACTIONS = ["archive", "delete", "keep"] as const;
export type PrChatAction = (typeof PR_CHAT_ACTIONS)[number];
export const PR_CHAT_ACTION_LABELS: Record<PrChatAction, string> = { archive: "アーカイブ", delete: "削除", keep: "そのまま" };

/** 知らせの見出し（「PR #12 がマージされました」） */
export const prNoticeTitle = (notice: WorktreePrNotice) => `PR #${notice.pr.number} が${notice.pr.state === "MERGED" ? "マージされました" : "マージされずに閉じられました"}`;

/** 消している間の印の名前（押せない。済めば印ごと消え、失敗すれば「マージ済み」「閉じた」に戻る） */
export const PR_NOTICE_CLEANING_LABEL = "片付け中";

/** 印の短い名前（「マージ済み」「閉じた」。消している間は「片付け中」） */
export const prNoticeMarkLabel = (notice: WorktreePrNotice) => (notice.cleaning ? PR_NOTICE_CLEANING_LABEL : PR_STATE_LABELS[prStateOf(notice.pr.state, false)]);

/** ワークツリーの扱いの初めの値（マージされたら片付け、閉じられたら作業を失わないようブランチは残す。ブランチのないワークツリーはフォルダだけ） */
export const defaultWorktreeAction = (notice: WorktreePrNotice): PrWorktreeAction => (notice.pr.state === "MERGED" ? "both" : "worktree");

/** アーカイブ・削除をするチャット（親も入っている子チャットは、親と一緒に扱われるので除く） */
/** 知らせを見分けるキー（プロジェクト・ワークツリー・PR の番号。Mac の開き直す頼みとスマホのボトムシートが同じ知らせかを見る） */
export const prNoticeKey = (n: Pick<WorktreePrNotice, "project_id" | "worktree" | "pr">) => `${n.project_id}:${n.worktree}:${n.pr.number}`;

/** その知らせのワークツリーのチャット（子チャットも。アーカイブしたものは除く = 片付けの対象。Mac とスマホとコアで同じ） */
export const isPrNoticeChat = (chat: Pick<Chat, "project_id" | "worktree_path" | "archived_at">, notice: Pick<WorktreePrNotice, "project_id" | "worktree">) =>
  chat.project_id === notice.project_id && chat.worktree_path === notice.worktree && chat.archived_at === null;

export function rootChatIds(chats: Pick<Chat, "id" | "parent_chat_id">[]): number[] {
  const ids = new Set(chats.map((c) => c.id));
  return chats.filter((c) => c.parent_chat_id === null || !ids.has(c.parent_chat_id)).map((c) => c.id);
}

/**
 * 確認に出す注意（作業中のチャット・消すときの注意 removalNotes・固定したチャット・チャットの削除）。pinned は片付けるチャットとその子孫（別の作業場所のものも）の固定の数。
 * 消さないなら、ワークツリーの中身の注意は出さない
 */
export function prNoticeWarnings(info: WorktreeRemovalInfo | undefined, running: number, pinned: number, action: PrWorktreeAction, chatAction: PrChatAction): string[] {
  const removing = action !== "keep";
  return [
    running > 0 && (removing || chatAction !== "keep") && `作業中のチャットが ${running} 件あります。終わってから片付けてください。`,
    ...(removing && info ? removalNotes(info, { deleteBranch: action === "both" }) : []),
    chatAction !== "keep" && pinnedIncludedNote(pinned),
    chatAction === "delete" && `削除したチャットは Kickoff のゴミ箱に ${TRASH_KEEP_DAYS} 日入り、その間は Mac から戻せます。`,
  ].filter((w): w is string => Boolean(w));
}

/** チャットの扱いで効くもの（そのワークツリーのチャットがなければ選んでいても「そのまま」） */
export const effectivePrChatAction = (chatCount: number, chatAction: PrChatAction): PrChatAction => (chatCount > 0 ? chatAction : "keep");

/** 何もしない選び方（ワークツリーもチャットも残す。ボタンは「このままにする」） */
export const prNoticeDoesNothing = (action: PrWorktreeAction, chatAction: PrChatAction) => action === "keep" && chatAction === "keep";

/** 片付けられない（作業中のチャットがあるのに、消す・アーカイブ・削除を選んだ。作業中のまま作業場所を変えないため） */
export const prNoticeBlocked = (running: number, action: PrWorktreeAction, chatAction: PrChatAction) => running > 0 && !prNoticeDoesNothing(action, chatAction);

/** 選んだ扱いではブランチを消せない（ほかのチャットが、このブランチを元に移る予約をしている。理由は prNoticeWarnings に入る） */
export const prNoticeBranchHeld = (info: Pick<WorktreeRemovalInfo, "moving_from"> | undefined, action: PrWorktreeAction) => action === "both" && (info?.moving_from ?? null) !== null;

/**
 * 消すと失うものの短い一覧（調べられなかったこと・コミットしていない変更・プッシュしていないコミット）。スマホは、これがあるときだけ片付ける前にもう 1 回確かめる
 * （ゴミ箱から戻せるのは Mac だけなので）。消さないなら空
 */
export function prNoticeRisks(info: WorktreeRemovalInfo | undefined, action: PrWorktreeAction): string[] {
  if (action === "keep" || !info) return [];
  return [
    removalUnknown(info, action === "both") && "失うものがあるか調べられませんでした",
    info.changes > 0 && `コミットしていない変更 ${info.changes} ファイル`,
    info.has_remote && info.unpushed > 0 && `GitHub にプッシュしていないコミット ${info.unpushed} 件`,
  ].filter((r): r is string => Boolean(r));
}
