import type { TaskSummary } from "@shared/tasks/types";
import { confirm } from "@/foundation/ui/kit/ask";
import { confirmDoneWaits } from "@/features/tasks/ui/waits/waitActions";

/**
 * 片付けて移す前の確かめ。済んでいない完了待ち → たどれなくなるコミットの順に聞き、どこかでやめたら続きは聞かない（片付けてよければ true）。
 * 完了にすること自体をやめれば、消す話は要らないので、完了待ちを先にする。waiter = 完了にするタスク（取消なら null。完了待ちは聞かない）・
 * commitsWarning = commitsWarningOf の文（なければ null）
 */
export async function confirmClosing(waiter: TaskSummary | null, commitsWarning: string | null): Promise<boolean> {
  if (waiter && !(await confirmDoneWaits(waiter))) return false;
  return commitsWarning === null || (await confirm({ title: "コミットごと消しますか？", message: commitsWarning, confirmLabel: "コミットごと消す", danger: true })) !== null;
}
