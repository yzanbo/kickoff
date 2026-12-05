// 前の終了で打ち切った後片付けの「できなかった」のダイアログ（起動したメインのウィンドウで 1 回）。ダイアログの受け手（AskHost）が置かれてから出し、
// 閉じたら一覧から外す（置かれる前に出すと黙ってキャンセル扱いになり、知らせないまま外れてしまう。閉じる前に終了したら次の起動でまた出す）
import type { WorktreeCleanupLeftover } from "@shared/worktrees/cleanup";
import { alert, whenAskHost } from "@/foundation/ui/kit/ask";
import { leftoversDialog } from "./removalToastModel";

export interface LeftoverNoticeDeps {
  list(): Promise<WorktreeCleanupLeftover[]>;
  dismiss(id: string): Promise<unknown>;
}

export async function noticeLeftovers(deps: LeftoverNoticeDeps): Promise<void> {
  const leftovers = await deps.list().catch((): WorktreeCleanupLeftover[] => []);
  if (leftovers.length === 0) return;
  await whenAskHost();
  const { title, message } = leftoversDialog(leftovers);
  await alert(title, message);
  for (const l of leftovers) await deps.dismiss(l.id).catch(() => undefined);
}
