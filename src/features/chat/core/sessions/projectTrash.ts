// プロジェクトのゴミ箱の行を戻す・本当に消す（中のチャットを一緒に戻す・片付けるので chat が登録する。入れるのは projects の trashProject）。
// 3 日たったら、チャットの分と上の機能が足した後片付けを済ませてからプロジェクトの行を消す
import type { Project } from "@shared/projects/types";
import type { ProjectTrashDetails } from "@shared/trash/types";
import type { TrashApi, TrashKindDef } from "@/features/trash/core/index";
import { purgeChatsOf, restoreChatsOf, type ChatPurgeDeps } from "./chatTrash";

/**
 * プロジェクトを本当に消すときの上の機能の後片付け（choices はゴミ箱に入れる確かめで聞いた選択。notes が登録: 「一緒に消す」なら AI に見せないノートを消す）。
 * プロジェクトの行を消す前に呼ぶ（フォルダ名などを行から読むため）。失敗したら行を残し、次の片付けでやり直す
 */
export type ProjectPurgeStep = (project: Project, choices: Readonly<Record<string, string>>) => Promise<void>;

/** ゴミ箱の種類 project の扱い（createChat が trash の registerKind に渡す） */
export function projectTrashKind(trashBin: Pick<TrashApi, "purge">, deps: ChatPurgeDeps, steps: readonly ProjectPurgeStep[] = []): TrashKindDef {
  return {
    kind: "project",
    restore: (item) => {
      if (item.project_id === null) return;
      deps.store.projects.setTrashed(item.project_id, null);
      restoreChatsOf(deps.store, item.id);
    },
    purge: async (item, signal) => {
      if (item.project_id === null) return;
      // そのプロジェクトのほかのゴミ箱の行（先に消したファイル・チャット）を先に片付ける（置き場のフォルダ・会話記録のファイルを残さない）
      for (const other of deps.store.trash.list(item.project_id)) {
        if (other.id !== item.id) await trashBin.purge(other);
      }
      await purgeChatsOf(deps, item.id, signal);
      const project = deps.store.projects.trashed().find((p) => p.id === item.project_id);
      const choices = (item.details as ProjectTrashDetails).choices ?? {};
      if (project) for (const step of steps) await step(project, choices);
      deps.store.projects.delete(item.project_id);
    },
  };
}
