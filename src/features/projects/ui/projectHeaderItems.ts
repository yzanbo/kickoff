// プロジェクトの画面の見出しに、ほかの機能が並べるもの（拡張点 projectHeaderItems）: 切り替えの右のボタンと、右の数の欄の組。
// 持ち主の機能が ui/contributes.ts で登録し、ProjectHeader が置き場所ごとに order の順に描く
import type { ComponentType } from "react";
import type { Project } from "@shared/projects/types";
import { definePoint } from "@/foundation/ui/points";

/** 見出しの中の置き場所: afterViews = ボード / チャットの切り替えの右、stats = 右の数の欄 */
export const PROJECT_HEADER_SLOTS = ["afterViews", "stats"] as const;
export type ProjectHeaderSlot = (typeof PROJECT_HEADER_SLOTS)[number];

export interface ProjectHeaderItem {
  id: string;
  slot: ProjectHeaderSlot;
  /** 同じ置き場所の中の順 */
  order: number;
  /** すぐ描ける部品（後から読む部品を出すなら、この中で Suspense で包む。見出しは包まない） */
  Component: ComponentType<{ project: Project }>;
}

export const projectHeaderItems = definePoint<ProjectHeaderItem>("projectHeaderItems", { key: (i) => i.id, order: (a, b) => a.order - b.order });
