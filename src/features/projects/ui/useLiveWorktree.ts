import { useEffect, useEffectEvent, useState } from "react";
import { showToast } from "@/foundation/ui/kit/toast";
import { goneWorktreeNotice, isGoneWorktree, isStillGone } from "@/foundation/ui/workplace/workplace";
import { useWorktrees, worktreesStore } from "@/foundation/ui/workplace/worktreesStore";

/** 同じワークツリーを本体に戻した知らせを、もう一度出さない間（真ん中の画面・ツールパネル・別ウィンドウが同時に戻しても知らせは 1 つ） */
const NOTICE_GAP_MS = 10_000;
/** 知らせた作業場所（"<projectId>:<worktree>"）と時刻。effect の中だけで読み書きする */
const noticedAt = new Map<string, number>();

function noticeOnce(key: string, message: string) {
  const now = Date.now();
  if (now - (noticedAt.get(key) ?? -Infinity) < NOTICE_GAP_MS) return;
  noticedAt.set(key, now);
  showToast(message);
}

/** 中の部品に渡して見せた作業場所 */
interface Shown {
  projectId: number;
  worktree: string | null;
}

/**
 * 中の部品に渡す作業場所（純粋）。missing = 手元の一覧にない / gone = 取り直した一覧にもない / shown = 最後に見せた作業場所（なければ null）。
 * 確かめている間は、最後に見せていたものを見せ続ける（描くのをやめると、中の書きかけが消える）。まだ何も見せていなければ undefined
 */
export function shownWorktreeOf({ projectId, worktree }: Shown, { missing, gone, shown }: { missing: boolean; gone: boolean; shown: Shown | null }): string | null | undefined {
  if (!missing) return worktree;
  if (gone) return null;
  return shown?.projectId === projectId ? shown.worktree : undefined;
}

/**
 * 見ている作業場所（worktree。null = 本体）を、いまあるものに直して返す。もうないワークツリー（アプリの外で消された・片付けた・
 * ブランチにプロジェクトのフォルダがない）なら本体（null）を返し、onGone で覚えた値も戻してもらい、戻したことを知らせる
 * （黙って戻すと、選んだワークツリーやそこで開くよう頼んだファイルが出ない理由が分からないため）。
 * 手元の一覧にないだけでは決めず、取り直した一覧にもないときだけ戻す（作ったばかりのワークツリーは、取り直すまで一覧にない）。
 * 確かめている間は、最後に見せていた作業場所を返す。まだ何も見せていなければ undefined で、呼ぶ側は中の部品を描かない（コアに断られて、エラーが一瞬出るため）。
 * 一覧を読み込む前と skip のとき（作業場所がこのプロジェクトのものと限らない間）は、渡された作業場所のまま返す
 */
export function useLiveWorktree(projectId: number, worktree: string | null, { skip, onGone }: { skip: boolean; onGone: () => void }): string | null | undefined {
  const checking = skip ? null : worktree;
  const worktrees = useWorktrees(projectId);
  useEffect(() => {
    if (checking) worktreesStore.ensure(projectId);
  }, [projectId, checking]);
  const missing = isGoneWorktree(worktrees, checking);
  // 取り直した一覧にもなかった作業場所（null = まだ確かめていない）
  const [confirmed, setConfirmed] = useState<string | null>(null);
  useEffect(() => {
    if (!missing || !checking) return;
    let current = true;
    void isStillGone(() => worktreesStore.reload(projectId), checking).then((still) => {
      if (current && still) setConfirmed(checking);
    });
    return () => {
      current = false;
      // 同じ場所に作り直されたときに、前に確かめた答えを使わない
      setConfirmed(null);
    };
  }, [projectId, checking, missing]);
  const gone = missing && confirmed === checking;
  const forget = useEffectEvent(() => {
    if (checking) noticeOnce(`${projectId}:${checking}`, goneWorktreeNotice(worktrees, checking));
    onGone();
  });
  useEffect(() => {
    if (gone) forget();
  }, [gone]);
  const [shown, setShown] = useState<Shown | null>(null);
  const live = shownWorktreeOf({ projectId, worktree }, { missing, gone, shown });
  if (!skip && live !== undefined && (shown?.projectId !== projectId || shown.worktree !== live)) setShown({ projectId, worktree: live });
  return live;
}
