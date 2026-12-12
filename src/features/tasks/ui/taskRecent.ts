// ⌘K の「最近開いたもの」でタスクを指す形（鍵は種類と id だけなので、id にプロジェクトを入れる）
import type { RecentRef } from "@/features/palette/ui";

/** プロジェクトのタスク（1 件の画面で見せたもの・⌘K から開いたもの） */
export const taskRecentRef = (projectId: number, number: number): RecentRef => ({ kind: "task", id: `${projectId}:${number}`, projectId });
