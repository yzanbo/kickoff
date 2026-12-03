// ツールパネルの画面を、その画面だけの新しいウィンドウ（別ウィンドウの種類 view）で開く。ウィンドウはプロジェクトと画面ごとに 1 つ
// （行き先が同じなので、もう開いていればメインプロセスがそのウィンドウを前に出す）
import type { ViewScope } from "@/features/panel/ui";
import type { Project } from "@shared/projects/types";
import { openPopout } from "@/foundation/ui/navigation/popout";
import type { ProjectViewDef } from "@/features/projects/ui/projectViews";

declare module "@/foundation/ui/navigation/windowBus" {
  interface WindowMessageMap {
    /** 画面だけの別ウィンドウが開いた・閉じた（メインのウィンドウは、どれかが開いている間いまの画面 mainRoute を送る。key はウィンドウの行き先 popoutPath。閉じた知らせ onPopoutClosed と同じ文字） */
    viewWindow: { key: string; open: boolean };
  }
}

/** 新しいウィンドウで開ける画面か（ブラウザは除く。ページはタブごとに別ウィンドウにできるので） */
export const canOpenViewWindow = (def: Pick<ProjectViewDef, "keepAlive">): boolean => !def.keepAlive;

export const openViewWindow = (project: Pick<Project, "id" | "name">, def: ProjectViewDef): void =>
  void openPopout({ kind: "view", projectId: project.id, view: def.id }, `${def.tip ?? def.label}（${project.name}）`);

/**
 * 画面だけの別ウィンドウの、欄の範囲の頭（開いたファイル・ノートのタブを、メインのツールパネルとも、ほかのウィンドウとも別に覚える。
 * ウィンドウはプロジェクトと画面ごとに 1 つなので、同じ範囲を 2 つのウィンドウが書くことはない）
 */
export const viewWindowScope = (projectId: number, view: string): ViewScope => `view-win-${projectId}-${view}`;
