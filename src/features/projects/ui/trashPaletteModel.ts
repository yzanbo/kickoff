// ⌘K の「ゴミ箱」の節の計算（純粋）: 最近開いたものでゴミ箱の行を指す形（行の右に出す元の場所のフォルダは AI の探すツールと同じ @shared/trash/origin）
import type { RecentRef } from "@/features/palette/ui";

/** 最近開いたものでゴミ箱の行を指す形（id はゴミ箱の ID） */
export const trashItemRecentRef = (projectId: number, trashId: string): RecentRef => ({ kind: "trashItem", id: trashId, projectId });
