// 片付けのボトムシート（ワークツリーの PR の知らせ）の決め方（純粋な関数）。選ぶものと注意・片付けられない条件はパソコンと同じ @shared/worktrees/prNotice。
// ここは、スマホだけのもの（この端末で一度開いた覚え・頼む本文・片付ける前のもう 1 回の確かめの文）
import type { ChatCleanupAction } from "@shared/chat/chatCleanup";
import type { WorktreePrNotice, WorktreeRemovalInfo } from "@shared/git/types";
import type { PrCleanupBody } from "@shared/worktrees/contract";
import { removalNeedsForce } from "@shared/worktrees/removal";
import { prNoticeKey, prNoticeRisks, type PrWorktreeAction } from "@shared/worktrees/prNotice";

/** この端末で覚える知らせの数（古いものから捨てる。保管庫の 1 つの値を小さく保つ） */
export const SEEN_MAX = 40;

/** この端末で覚える知らせの見分け（プロジェクトと PR の番号。パソコンの「閉じた」の覚えと同じ単位） */
export const prNoticeSeenKey = (n: Pick<WorktreePrNotice, "project_id" | "pr">) => `${n.project_id}:${n.pr.number}`;

/**
 * そのワークツリーのチャットを開いたとき、片付けのボトムシートをひとりでに開くか: この端末でまだ開いていない（「あとで」も含む）・片付け中でない知らせ。
 * パソコンで閉じた覚え（dismissed）とは別に数える（スマホでは初めて開いたときに 1 回だけ出す）。
 * covered = ほかのシートを出している間と、後ろの画面にいる間は開かない（シートは同時に 2 つ出せず、見ないまま「開いた」と覚えてしまうため）。終わったあとで開く
 */
export const shouldAutoOpen = (notice: WorktreePrNotice | null, seen: readonly string[], covered = false): notice is WorktreePrNotice =>
  notice !== null && !covered && !notice.cleaning && !seen.includes(prNoticeSeenKey(notice));

/** 開いているボトムシートの知らせの、本体の今のもの（片付いた・片付け中なら null = 閉じる） */
export const openedNoticeOf = (notices: readonly WorktreePrNotice[], opened: WorktreePrNotice | null): WorktreePrNotice | null =>
  (opened && notices.find((n) => !n.cleaning && prNoticeKey(n) === prNoticeKey(opened))) ?? null;

/**
 * 次に開いておく知らせ（描いている間に合わせるので、変わらなければ同じ物を返す）。ひとりでに開くのは、開いた覚えを読み終えてから
 * （seen が null の間に開くと、前に「あとで」としたものまで開き直す）。本体の今の一覧にない知らせは開かない（開いてすぐ閉じるのを繰り返す）
 */
export function nextOpenedNotice(
  opened: WorktreePrNotice | null,
  { notices, auto, seen, covered }: { notices: readonly WorktreePrNotice[]; auto: WorktreePrNotice | null; seen: readonly string[] | null; covered: boolean },
): WorktreePrNotice | null {
  if (opened) return openedNoticeOf(notices, opened) && opened;
  return seen !== null && shouldAutoOpen(auto, seen, covered) && openedNoticeOf(notices, auto) ? auto : null;
}

/** 開いた覚えを足す（新しいものを後ろに。上限を超えたら古いものから捨てる。もうあれば同じものを返す） */
export function withSeen(seen: readonly string[], key: string): readonly string[] {
  if (seen.includes(key)) return seen;
  return [...seen, key].slice(-SEEN_MAX);
}

/** 保管庫から読んだ覚え（読めない・形の合わないものは空） */
export function parseSeen(raw: string | null): readonly string[] {
  if (!raw) return [];
  try {
    const v: unknown = JSON.parse(raw);
    return Array.isArray(v) ? v.filter((k): k is string => typeof k === "string").slice(-SEEN_MAX) : [];
  } catch {
    return [];
  }
}

/** ボトムシートで選んだもの（チェックは、出したときだけ効く） */
export interface PrCleanupChoice {
  worktreeAction: PrWorktreeAction;
  chatAction: ChatCleanupAction;
  downVolumes: boolean;
  dropConnections: boolean;
  closeTerminals: boolean;
}

/** 出したチェック（「コンテナとデータも消す」「この接続も消す」「開いているターミナルも閉じる」） */
export interface ShownChecks {
  volumes: boolean;
  connections: boolean;
  terminals: boolean;
}

/**
 * 本体に頼む片付け（パソコンの片付けのダイアログと同じ選び方）。コミットしていない変更は、確かめの中で知らせたうえで消すので force。
 * 出さなかったチェックは消さない（ターミナルだけは、確かめたあとに開いたものもゴミ箱の中で動かし続けないよう閉じる）
 */
export function cleanupBodyOf(choice: PrCleanupChoice, info: WorktreeRemovalInfo | null, shown: ShownChecks): PrCleanupBody {
  return {
    worktree_action: choice.worktreeAction,
    chat_action: choice.chatAction,
    force: info !== null && removalNeedsForce(info),
    down_volumes: shown.volumes && choice.downVolumes,
    drop_db_connections: shown.connections && choice.dropConnections,
    close_terminals: !shown.terminals || choice.closeTerminals,
  };
}

/** 片付ける前にもう 1 回確かめる文（コミットしていない変更・プッシュしていないコミットがあるときだけ。なければ null） */
export function riskConfirmText(info: WorktreeRemovalInfo | null, action: PrWorktreeAction): string | null {
  const risks = prNoticeRisks(info ?? undefined, action);
  if (risks.length === 0) return null;
  return [...risks.map((r) => `・${r}`), "", "消したワークツリーをゴミ箱から戻せるのは Mac だけです。"].join("\n");
}
