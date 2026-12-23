// プロジェクトのグループを消す確かめで、上の機能が一緒に聞く選択の拡張点（snippets がそのグループの定型文の扱いを登録する）。
// 選んだ値は消す本文の choices（キー = key）で送り、コアに登録した同じキーの処理（ProjectsApi.addGroupRemoval）が読む
import type { ProjectGroup } from "@shared/projects/groups";
import type { AskSelect } from "@/foundation/ui/kit/ask";
import { definePoint } from "@/foundation/ui/points";

/** 聞く選択と、確かめの本文に足す説明 */
interface ProjectGroupDeleteQuestion {
  select: AskSelect;
  message: string;
  /** 選んだものから、送る値を作る */
  valueOf(selected: string): unknown;
}

export interface ProjectGroupDeleteChoice {
  /** コアに登録した処理のキー */
  key: string;
  /** そのグループで聞くこと（聞かないなら null）。empty はプロジェクトが 1 つも入っていないか。読めなければ投げる（グループは消さない） */
  ask(group: ProjectGroup, empty: boolean): Promise<ProjectGroupDeleteQuestion | null>;
}

export const projectGroupDeleteChoices = definePoint<ProjectGroupDeleteChoice>("projectGroupDeleteChoices", { key: (c) => c.key });

/** 確かめで聞くこと（確かめのダイアログは選択を 1 つだけ出せるので、聞くことのある最初の 1 つ。読めなければ投げる） */
export async function deleteQuestionOf(group: ProjectGroup, empty: boolean): Promise<(ProjectGroupDeleteQuestion & { key: string }) | null> {
  for (const choice of projectGroupDeleteChoices.items()) {
    const question = await choice.ask(group, empty);
    if (question) return { key: choice.key, ...question };
  }
  return null;
}
