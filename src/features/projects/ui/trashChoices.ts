// プロジェクトをゴミ箱に入れる確かめで、上の機能が一緒に聞く選択の拡張点（notes が AI に見せないノートを残すか一緒に消すかを登録する）。
// 選んだ値はゴミ箱に入れるクエリ（キー = key）で送り、コアがゴミ箱の行に持つ。本当に消すとき（3 日後・「今すぐ消す」）に登録した機能が読む
import type { LeaveScope } from "@shared/foundation/ipc";
import type { Project } from "@shared/projects/types";
import type { AskSelect } from "@/foundation/ui/kit/ask";
import { definePoint } from "@/foundation/ui/points";

/** そのプロジェクトで聞く選択と、確かめの本文に足す説明 */
export interface ProjectTrashQuestion {
  select: AskSelect;
  message: string;
}

/** 一緒に聞く選択 1 つ（聞くことがなければ ask は null を返す = いまと同じ確かめ） */
export interface ProjectTrashChoice {
  /** コアに登録した選択のキー（ゴミ箱に入れるクエリのキー） */
  key: string;
  /** そのプロジェクトで聞くこと（聞かないなら null。読めなかったときも null = コアは初めの値で扱う） */
  ask(project: Project): Promise<ProjectTrashQuestion | null>;
}

/** プロジェクトと一緒に閉じる別ウィンドウ（消す前に、その中の書きかけも全部確かめる） */
export interface ProjectWindows {
  id: string;
  /** そのプロジェクトのウィンドウの、行き先の頭 */
  heads(projectId: number): string[];
}

export const projectWindows = definePoint<ProjectWindows>("projectWindows", { key: (w) => w.id });

/** 消す前に確かめる範囲: 一緒に閉じる別ウィンドウと、どのウィンドウで開いていても、そのプロジェクトの文書（見分けは「プロジェクト:…」） */
export const projectLeaveScope = (projectId: number): LeaveScope => ({ windows: projectWindows.items().flatMap((w) => w.heads(projectId)), under: [`${projectId}:`] });

export const projectTrashChoices = definePoint<ProjectTrashChoice>("projectTrashChoices", { key: (c) => c.key });

/** 確かめで聞く選択（確かめのダイアログは選択を 1 つだけ出せるので、聞くことのある最初の 1 つ） */
export async function trashChoiceOf(project: Project): Promise<(ProjectTrashQuestion & { key: string }) | null> {
  for (const choice of projectTrashChoices.items()) {
    const question = await choice.ask(project).catch(() => null);
    if (question) return { key: choice.key, ...question };
  }
  return null;
}
