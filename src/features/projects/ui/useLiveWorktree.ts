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

/**
 * 見ている作業場所（worktree。null = 本体）を、いまあるものに直して返す。もうないワークツリー（アプリの外で消された・片付けた・
 * ブランチにプロジェクトのフォルダがない）なら本体（null）を返し、onGone で覚えた値も戻してもらい、戻したことを知らせる
 * （黙って戻すと、選んだワークツリーやそこで開くよう頼んだファイルが出ない理由が分からないため）。
 * 中の部品が問い合わせる前に決める（中の部品はコアに断られるとエラーだけを描くため）。
 * 手元の一覧にないだけでは決めず、取り直した一覧にもないときだけ戻す（作ったばかりのワークツリーは、取り直すまで一覧にない）。
 * 一覧を読み込む前・確かめている間と skip のとき（作業場所がこのプロジェクトのものと限らない間）は、渡された作業場所のまま返す
 */
export function useLiveWorktree(projectId: number, worktree: string | null, { skip, onGone }: { skip: boolean; onGone: () => void }): string | null {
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
  return gone ? null : worktree;
}
