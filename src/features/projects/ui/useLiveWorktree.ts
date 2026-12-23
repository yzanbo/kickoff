import { useEffect, useEffectEvent, useState } from "react";
import { showToast } from "@/foundation/ui/kit/toast";
import type { GitWorktree } from "@shared/foundation/workplace";
import { checkWorktree, goneWorktreeNotice, isGoneWorktree } from "@/foundation/ui/workplace/workplace";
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

/** 手元の一覧になかったので、取り直して確かめた答え。list = 確かめ終えたときに手元にあった一覧（取り直せなかったら、前のまま） */
interface Checked {
  worktree: string;
  answer: "gone" | "unknown";
  list: readonly GitWorktree[] | undefined;
}

/** 見ている作業場所のいまの様子（純粋）。listed = 一覧にある（本体・一覧を読む前も）/ checking = 取り直して確かめている / unknown = 取り直せなかった / gone = 本当にない */
export function liveStateOf(worktree: string | null, list: readonly GitWorktree[] | undefined, checked: Checked | null): "listed" | "checking" | "unknown" | "gone" {
  if (!isGoneWorktree(list, worktree)) return "listed";
  if (checked?.worktree !== worktree) return "checking";
  // 取り直せなかったあとに届いた一覧は、読み直したものなので、それにもなければ本当にない
  return checked.answer === "unknown" && checked.list === list ? "unknown" : "gone";
}

/**
 * 中の部品に渡す作業場所（純粋）。shown = 最後に見せた作業場所（なければ null）。
 * 確かめている間は、最後に見せていたものを見せ続ける（描くのをやめると、中の書きかけが消える）。まだ何も見せていなければ undefined。
 * 確かめられなければ、選んだまま見せる（つながらないだけで本体に戻すと、作ったばかりのワークツリーのつもりで本体を見てしまう）
 */
export function shownWorktreeOf({ projectId, worktree }: Shown, state: ReturnType<typeof liveStateOf>, shown: Shown | null): string | null | undefined {
  if (state === "gone") return null;
  if (state !== "checking") return worktree;
  return shown?.projectId === projectId ? shown.worktree : undefined;
}

/**
 * 見ている作業場所（worktree。null = 本体）を、いまあるものに直して返す。もうないワークツリー（アプリの外で消された・片付けた・
 * ブランチにプロジェクトのフォルダがない）なら本体（null）を返し、onGone で覚えた値も戻してもらい、戻したことを知らせる
 * （黙って戻すと、選んだワークツリーやそこで開くよう頼んだファイルが出ない理由が分からないため）。
 * 手元の一覧にないだけでは決めず、取り直した一覧にもないときだけ戻す（作ったばかりのワークツリーは、取り直すまで一覧にない）。
 * 確かめている間は、最後に見せていた作業場所を返す。まだ何も見せていなければ undefined で、呼ぶ側は中の部品を描かない（コアに断られて、エラーが一瞬出るため）。
 * 取り直せなかったときは決めずに、渡された作業場所のまま返す（次に一覧が届いたら、それで決める）。
 * 一覧を読み込む前と skip のとき（作業場所がこのプロジェクトのものと限らない間）は、渡された作業場所のまま返す
 */
export function useLiveWorktree(projectId: number, worktree: string | null, { skip, onGone }: { skip: boolean; onGone: () => void }): string | null | undefined {
  const checking = skip ? null : worktree;
  const worktrees = useWorktrees(projectId);
  useEffect(() => {
    if (checking) worktreesStore.ensure(projectId);
  }, [projectId, checking]);
  const missing = isGoneWorktree(worktrees, checking);
  const [checked, setChecked] = useState<Checked | null>(null);
  useEffect(() => {
    if (!missing || !checking) return;
    let current = true;
    void checkWorktree(() => worktreesStore.reload(projectId), checking).then((answer) => {
      if (current && answer !== "listed") setChecked({ worktree: checking, answer, list: worktreesStore.get(projectId).data });
    });
    return () => {
      current = false;
      // 同じ場所に作り直されたときに、前に確かめた答えを使わない
      setChecked(null);
    };
  }, [projectId, checking, missing]);
  const state = liveStateOf(checking, worktrees, checked);
  const gone = state === "gone";
  const forget = useEffectEvent(() => {
    if (checking) noticeOnce(`${projectId}:${checking}`, goneWorktreeNotice(worktrees, checking));
    onGone();
  });
  useEffect(() => {
    if (gone) forget();
  }, [gone]);
  const [shown, setShown] = useState<Shown | null>(null);
  const live = shownWorktreeOf({ projectId, worktree }, state, shown);
  if (!skip && live !== undefined && (shown?.projectId !== projectId || shown.worktree !== live)) setShown({ projectId, worktree: live });
  return live;
}
