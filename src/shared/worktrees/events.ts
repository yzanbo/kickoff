// ワークツリーの SSE の種類
import { event, type EventsOf, type EventTable } from "@shared/foundation/contract";
import type { WorktreePrNotice } from "@shared/git/types";
import type { WorktreeCleanupEvent, WorktreeRestoreProgress } from "./cleanup";

export const worktreeEvents = {
  /** プロジェクトのブランチを替えた・コミットした・プッシュした・ワークツリーを足した・消した（コアの HEAD と参照の見張り。画面はワークツリーの一覧と全変更の数を取り直す） */
  worktrees_changed: event<{ project_id: number }>(),
  /** ワークツリーの PR の知らせ（そのプロジェクトの分を丸ごと。変わったときだけ。スマホの印も） */
  worktree_prs: event<{ project_id: number; notices: WorktreePrNotice[] }>({ access: "device" }),
  /** ワークツリーの後片付け（消したあと裏で進める手順）の始まり・進み具合・済んだ・失敗と、後片付けのない消去が済んだこと（画面は頼んだウィンドウ window_id でトーストとダイアログを出す） */
  worktree_cleanup: event<WorktreeCleanupEvent>(),
  /** ゴミ箱から外付けのディスクへワークツリーを写し直している割合（戻すのを待つ間の進み具合） */
  worktree_restore_progress: event<WorktreeRestoreProgress>(),
} as const satisfies EventTable;

declare module "@shared/foundation/contract" {
  interface ServerEventMap extends EventsOf<typeof worktreeEvents> {}
}
