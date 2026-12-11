// worktrees がステータスバーに出す項目: 本体のブランチ
import type { StatusBarItem } from "@/foundation/ui/shell/points";
import { StatusBarBranch } from "./StatusBarBranch";

export const branchStatusBarItem: StatusBarItem = { id: "branch", side: "start", order: 50, Item: StatusBarBranch };
