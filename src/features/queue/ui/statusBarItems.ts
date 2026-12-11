// queue がステータスバーに出す項目: 起動したときの再開の確かめで、まだ決めていないもの（押すとダイアログを開き直す）
import type { StatusBarItem } from "@/foundation/ui/shell/points";
import { RestartResumeStatusBarButton } from "./restartResume/RestartResumeStatusBarButton";

export const restartResumeStatusBarItem: StatusBarItem = { id: "restartResume", side: "start", order: 70, Item: RestartResumeStatusBarButton };
