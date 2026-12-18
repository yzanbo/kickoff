// 片付けの知らせのボタン（［片付ける］・× で閉じる）。［完了にしない］は元に戻すボタンと同じ状態の移し（PATCH の via: undo。stateEdits の refuseUndo）で、
// 印は移したときに moveInTx が消す。印は控えに入れないので、消しても控えは書き直さず、知らせ（SSE の tasks）だけ出す
import type { Project } from "@shared/projects/types";
import { CLEANUP_NOT_SHOWN, CLEANUP_WAIT_NOTE } from "@shared/tasks/cleanup";
import { Conflict } from "@/foundation/core/errors";
import type { TaskChats } from "./chats";
import { NO_CLEANUP_MARK } from "./cleanupModel";
import type { TaskService } from "./service";

export type TaskCleanup = ReturnType<typeof createTaskCleanup>;

export function createTaskCleanup(d: { service: TaskService; chats: Pick<TaskChats, "archiveChats"> }) {
  const s = d.service;
  /** 印を消す（出ていなければ何もしない） */
  const clear = (project: Project, number: number): void => {
    const t = s.require(project, number);
    if (t.cleanup_notice_at === null) return;
    s.tasks.update(t.id, NO_CLEANUP_MARK);
    s.changed(project, t.number);
  };
  return {
    /**
     * ［片付ける］: 選んだならつないだチャットをアーカイブしてから（作業中の家系はしまわずに残す）、印を消す。知らせが出ていない・つないだチャットが作業中なら、
     * 何も変えずに断る（409）。ワークツリーは、画面が通ったあとで 1 つずつ確かめて消す（人が完了にするときのダイアログと同じ）
     */
    async cleanup(project: Project, number: number, archiveChats: boolean): Promise<void> {
      const t = s.require(project, number);
      const notice = s.cleanupOf(project, t);
      if (notice === null) throw new Conflict(CLEANUP_NOT_SHOWN);
      if (notice.chats_working) throw new Conflict(CLEANUP_WAIT_NOTE);
      if (archiveChats) await d.chats.archiveChats(project, t);
      clear(project, number);
    },
    /** × で閉じる（印を消すだけ。いつでもでき、出ていなければ何もしない） */
    dismiss: (project: Project, number: number): void => clear(project, number),
  };
}
