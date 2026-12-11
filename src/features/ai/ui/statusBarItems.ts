// ai がステータスバーに出す項目: CLI が使えないときのチップ（左）・AI ごとの使用状況（右）
import type { StatusBarItem } from "@/foundation/ui/shell/points";
import { StatusBarToolNotices } from "./StatusBarToolNotices";
import { StatusBarUsage } from "./usage/StatusBarUsage";

export const toolNoticesStatusBarItem: StatusBarItem = { id: "toolNotices", side: "start", order: 40, Item: StatusBarToolNotices };
export const usageStatusBarItem: StatusBarItem = { id: "usage", side: "end", order: 10, Item: StatusBarUsage };
