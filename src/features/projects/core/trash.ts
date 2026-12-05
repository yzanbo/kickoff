// プロジェクトを Kickoff のゴミ箱に入れる。ゴミ箱にある間はプロジェクトの行（チャット・DB の接続・定型文・設定など、プロジェクトに付くもの）を丸ごと残し、
// ふだんの読み取りから外すだけ。中のチャットは、上の機能 chat が登録した関数が同じ行で入れる（chats.trashed_with）。戻す・本当に消すのは chat が登録する種類の扱い
import type { DatabaseSync } from "node:sqlite";
import type { Project } from "@shared/projects/types";
import { tx } from "@/foundation/core/db/tx";
import type { TrashApi } from "@/features/trash/core/index";

/** プロジェクトをゴミ箱へ入れる（作業中のチャットがないことは呼ぶ側が確かめる。中のチャットは trashed が同じ行で入れる。choices は確かめで聞いた選択）。入れたゴミ箱の行を返す */
export function trashProject(
  deps: {
    db: Pick<DatabaseSync, "exec" | "isTransaction">;
    projects: { setTrashed(id: number, at: string | null): void };
    trashBin: Pick<TrashApi, "addRecord">;
    trashed: (project: Project, trashId: string, at: string) => void;
  },
  project: Project,
  at = new Date().toISOString(),
  choices: Record<string, string> = {},
): ReturnType<TrashApi["addRecord"]> {
  // 行を足して中のチャットとプロジェクトを隠すまでを 1 つに（間で失敗すると、中身のないゴミ箱の行が残るため）
  return tx(deps.db, () => {
    // 確かめで聞いた選択は行に持つ（本当に消すとき = 3 日後の片付け・「今すぐ消す」に、聞いた機能が読む。そのとき利用者がいるとは限らない）
    const details = Object.keys(choices).length > 0 ? { choices } : {};
    const item = deps.trashBin.addRecord({ project_id: project.id, kind: "project", label: project.name, details });
    deps.trashed(project, item.id, at);
    deps.projects.setTrashed(project.id, at);
    return item;
  });
}

/** 同じフォルダのプロジェクトがゴミ箱にあれば、そのプロジェクト（もう一度登録しようとしたときに、戻すよう知らせる） */
export function trashedProjectAt(projects: { trashed(): Project[] }, matches: (project: Project) => boolean): Project | undefined {
  return projects.trashed().find(matches);
}
