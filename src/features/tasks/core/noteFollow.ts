// ノートのフォルダの中で起きたこと（作った・動かした・ゴミ箱へ入れた・Kickoff の外で変わった）に、タスクの置き場を付いていかせる
import type { Kernel } from "@/foundation/core/kernel";
import type { TimerHandle } from "@/foundation/core/clock";
import { isUnder } from "@shared/foundation/path";
import type { Project } from "@shared/projects/types";
import { TASK_ROOT } from "@shared/tasks/names";
import { numberedFolderOf, relocatedTaskPaths } from "@shared/tasks/relocate";
import type { NotesApi } from "@/features/notes/core/index";
import type { TaskService } from "./service";
import { transferRefusalOf, type TaskStructure } from "./structure";

/** 外での変更（Finder・AI のシェル）を続けて知らされたとき、置き場を読み直すまで待つ（ミリ秒） */
const RESYNC_MS = 300;

export interface NoteFollowDeps {
  notes: Pick<NotesApi, "onCreated" | "onMoved" | "onMovedAcross" | "onTrashed" | "addRelocator" | "addTransferGuard">;
  service: TaskService;
  structure: TaskStructure;
  projectOf(id: number): Project | undefined;
}

/** 登録して、止める関数を返す */
export function followNotes(k: Pick<Kernel, "bus" | "clock" | "log">, { notes, service, structure, projectOf }: NoteFollowDeps): () => void {
  // ノートの操作で作った・動かした・ゴミ箱へ入れたもの（タスク候補・タスクのフォルダ・参考資料のノート）に付いていく
  notes.onCreated((e) => structure.noteCreated(e));
  notes.onMoved((e) => structure.noteMoved(e));
  notes.onMovedAcross((e) => structure.noteMovedAcross(e));
  notes.onTrashed((e) => structure.noteTrashed(e));
  // 番号付きのタスクのフォルダは、ほかのプロジェクトへ移さない（タスク候補は移せる）
  notes.addTransferGuard((source, from, target) => transferRefusalOf(from, source, target));
  // 見つからないノートのパスに番号付きのフォルダがあれば、同じ番号のタスクのいまのフォルダで探し直す（外で名前を変えた直後でも当たるよう、読み直してから）。
  // 番号のないパスも、前の Kickoff の名前（タスク候補など）ならいまの名前で探す
  notes.addRelocator(async (project, path) => {
    const numbered = numberedFolderOf(path) !== null;
    if (numbered) await service.sync(project);
    return { reason: numbered ? "同じ番号のタスクのフォルダ" : "名前の変わったタスクの置き場", paths: relocatedTaskPaths(path, (number) => service.tasks.get(project.id, number)?.folder ?? null) };
  });
  // Kickoff の外（Finder・AI のシェル）でタスクの置き場が変わったら、読み直してフォルダの名前を覚え直す（続けて届く知らせはまとめる）
  const timers = new Map<number, TimerHandle>();
  const stop = k.bus.subscribe((event) => {
    if (event.type !== "notes" || (event.area !== undefined && event.area !== "notes")) return;
    if (event.path !== null && !isUnder(event.path, TASK_ROOT)) return;
    const projectId = event.project_id;
    k.clock.clearTimeout(timers.get(projectId));
    timers.set(
      projectId,
      k.clock.setTimeout(() => {
        timers.delete(projectId);
        const project = projectOf(projectId);
        // タスク候補が増えた・減ったなどは、フォルダの名前の覚え直しがなくても画面に取り直させる
        if (project)
          void service
            .sync(project)
            .then(() => service.changed(project, null))
            .catch((err) => k.log.warn("タスクの置き場を読み直せませんでした", err));
      }, RESYNC_MS),
    );
  });
  return () => {
    stop();
    for (const t of timers.values()) k.clock.clearTimeout(t);
    timers.clear();
  };
}
