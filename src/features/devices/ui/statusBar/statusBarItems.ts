// devices がステータスバーに出す項目: サーバーとの接続が切れたときのチップ
import type { StatusBarItem } from "@/foundation/ui/shell/points";
import { ConnectionStatusBarItem } from "./ConnectionStatusBarItem";

export const connectionStatusBarItem: StatusBarItem = { id: "connection", side: "start", order: 20, Item: ConnectionStatusBarItem };
