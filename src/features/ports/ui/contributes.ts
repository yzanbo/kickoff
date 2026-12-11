// ports が拡張点に出すもの（app/renderer/registry.ts が入れる）: ⌘K の「ポートを使っているプロセス」・ステータスバーのポート
import { statusBarItems } from "@/foundation/ui/shell/points";
import { portsCommand } from "./commands";
import { portsStatusBarItem } from "./statusBarItems";

export const contributes = [portsCommand, statusBarItems.item(portsStatusBarItem)];
