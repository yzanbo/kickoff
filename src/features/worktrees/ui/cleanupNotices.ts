// ワークツリーの後片付けの知らせの受け手（どのウィンドウにも置く）: 後片付けの SSE を、頼んだウィンドウ（閉じていた・AI の後始末ならメインのウィンドウ）のトーストとダイアログに出す。
// SSE をつなぎ直したら、切れていた間に終わった後片付けのトーストを閉じる。
// メインのウィンドウは起動したときに、前の終了で打ち切った後片付けもダイアログで知らせる。ゴミ箱から外付けのディスクへ戻す間の進み具合もここ
import { useEffect } from "react";
import { onServerEvent, onServerOpen } from "@/foundation/ui/api/events";
import { showProgressToast, type ProgressToast } from "@/foundation/ui/kit/toast";
import { MAIN_WINDOW_ID, thisWindowId } from "@/foundation/ui/navigation/windowId";
import { watchPopouts, windowIsOpen } from "@/foundation/ui/navigation/openPopouts";
import type { AppHost } from "@/foundation/ui/shell/points";
import { worktreesApi } from "./api/worktrees";
import { noticeLeftovers } from "./leftoverNotice";
import { restoreText, showsHere } from "./removalToastModel";
import { removalToasts } from "./removalToasts";

/** 前の終了の「できなかった」を、このウィンドウで聞いたか（読み込み直すまで 1 回。開発時に effect が 2 回流れても 2 回出さない） */
let leftoversAsked = false;

function showLeftovers() {
  if (leftoversAsked) return;
  leftoversAsked = true;
  void noticeLeftovers({ list: () => worktreesApi.worktreeCleanups().then((c) => c.leftovers), dismiss: (id) => worktreesApi.dismissCleanupLeftover(id) });
}

function useWorktreeCleanupNotices() {
  useEffect(() => {
    const here = { id: thisWindowId(), main: thisWindowId() === MAIN_WINDOW_ID };
    // 頼んだ別ウィンドウを閉じたかを見分けるので、知らせが届く前に別ウィンドウの一覧を読み始める
    if (here.main) watchPopouts();
    const off = onServerEvent("worktree_cleanup", (e) => {
      if (showsHere(e.window_id, here, windowIsOpen)) removalToasts.receive(e);
    });
    // 切れていた間の知らせは届かないので、動いている後片付けを聞き直す
    const offOpen = onServerOpen(() => void removalToasts.resync(() => worktreesApi.worktreeCleanups().then((c) => c.running)));
    if (here.main) showLeftovers();
    return () => {
      off();
      offOpen();
    };
  }, []);
}

export const worktreeCleanupHost: AppHost = { id: "worktreeCleanups", windows: "both", useEffect: useWorktreeCleanupNotices };

/** ゴミ箱から戻す頼みの間、その件を外付けのディスクへ写し直している割合をトーストに出す（写し直すときだけ届く。戻し終えたら閉じる） */
export function watchRestoreProgress(item: { id: string; label: string }): () => void {
  let toast: ProgressToast | null = null;
  const off = onServerEvent("worktree_restore_progress", (e) => {
    if (e.trash_id !== item.id) return;
    const text = restoreText(item.label, e.progress);
    if (toast) toast.update(text);
    else toast = showProgressToast(text);
  });
  return () => {
    off();
    toast?.close();
  };
}
