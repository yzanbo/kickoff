// ports がステータスバーに出す項目: プロジェクトのフォルダでポートを開いているプロセス（Mac のアプリの中だけ。ステータスバーを隠していても ⌘K からポップオーバーを開ける）
import type { StatusBarItem } from "@/foundation/ui/shell/points";
import { PortsButton, PortsFallback } from "./PortsButton";
import { portsAvailable } from "./native";

export const portsStatusBarItem: StatusBarItem = { id: "ports", side: "start", order: 60, Item: PortsButton, Fallback: PortsFallback, when: portsAvailable };
