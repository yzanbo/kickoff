// プロジェクトのゴミ箱の行を戻す・本当に消す（中のチャットを一緒に戻す・片付けるので chat が登録する。入れるのは projects の trashProject）。
// 3 日たったら、チャットの分と上の機能が足した後片付けを済ませてからプロジェクトの行を消す
import type { Project } from "@shared/projects/types";
import type { ProjectTrashDetails } from "@shared/trash/types";
import { tx } from "@/foundation/core/db/tx";
import type { TrashApi, TrashKindDef } from "@/features/trash/core/index";
import { purgeChatsOf, restoreChatsOf, whileRestoringChats, type ChatTrashKindDeps } from "./chatTrash";
import { rememberSession, sessionOfRow } from "./sessionTrashKind";

/**
 * プロジェクトを本当に消すときの上の機能の後片付け（choices はゴミ箱に入れる確かめで聞いた選択。notes が登録: 「一緒に消す」なら AI に見せないノートを消す）。
 * プロジェクトの行を消す前に呼ぶ（フォルダ名などを行から読むため）。失敗したら行を残し、次の片付けでやり直す
 */
export type ProjectPurgeStep = (project: Project, choices: Readonly<Record<string, string>>) => Promise<void>;

/** ゴミ箱の種類 project の扱い（createChat が trash の registerKind に渡す） */
export function projectTrashKind(trashBin: Pick<TrashApi, "purgeAll">, deps: ChatTrashKindDeps, steps: readonly ProjectPurgeStep[] = []): TrashKindDef {
  return {
    kind: "project",
    whileRestoring: (item, run) => whileRestoringChats(deps, item, run),
    restore: (item) => {
      if (item.project_id === null) return;
      deps.store.projects.setTrashed(item.project_id, null);
      restoreChatsOf(deps.store, item.id);
    },
    purge: async (item, ctx) => {
      if (item.project_id === null) return;
      // そのプロジェクトのほかのゴミ箱の行（先に消したファイル・チャット）を先に片付ける（置き場のフォルダ・会話記録のファイルを残さない）
      const others = deps.store.trash.list(item.project_id).filter((other) => other.id !== item.id);
      const { failures } = await trashBin.purgeAll(others, ctx);
      // 終了で止まったら、まだ試していないものがある（このまま進むと、プロジェクトの行と一緒に消えて中身だけが残る）
      ctx.signal.throwIfAborted();
      // AI の置き場にある会話は、消せなくても下で覚えに戻せる。ほかのものが残ったら、プロジェクトの行を残して次にやり直す
      const failed = failures.find((f) => !sessionOfRow(f.item)?.inPlace);
      if (failed) throw failed.error;
      await purgeChatsOf(deps, item.id, ctx);
      const project = deps.store.projects.trashed().find((p) => p.id === item.project_id);
      const choices = (item.details as ProjectTrashDetails).choices ?? {};
      if (project) for (const step of steps) await step(project, choices);
      const projectId = item.project_id;
      tx(deps.store.db, () => {
        // プロジェクトの行を消すと、残ったゴミ箱の行も一緒に消える。消せなかった会話は覚えに戻し、毎時の片付けに見させる
        for (const row of deps.store.trash.list(projectId)) {
          const session = sessionOfRow(row);
          if (session?.inPlace) rememberSession(deps.store, session, null);
        }
        deps.store.projects.delete(projectId);
      });
    },
  };
}
