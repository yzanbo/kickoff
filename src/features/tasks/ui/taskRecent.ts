// ⌘K の「最近開いたもの」でタスクを指す形（id はタスクの番号。プロジェクトは自分の欄に持つ）
import type { RecentRef } from "@/features/palette/ui";

/** プロジェクトのタスク（1 件の画面で見せたもの・⌘K から開いたもの） */
export const taskRecentRef = (projectId: number, number: number): RecentRef => ({ kind: "task", id: String(number), projectId });
