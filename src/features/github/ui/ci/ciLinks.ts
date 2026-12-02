// 右サイドバーの CI で開く実行（PR のチェックの「ログを開く」・CI の失敗の通知から）
import { writeSetting } from "@/foundation/ui/storage";
import { storage } from "@/features/github/ui/storage";
import { ciSelectedText } from "./ciView";
import { openSideView } from "@/features/projects/ui";

/** CI の画面で開いている実行をそれにする（jobId を渡すと、そのジョブを開く） */
function selectCiRun(projectId: number, runId: number, jobId: number | null = null) {
  writeSetting(storage.settings.ciSelected(projectId), ciSelectedText(runId, jobId));
}

/** 右サイドバーの CI で、その実行（とジョブ）を開く（開いているものは設定で共有） */
export function openCiRun(projectId: number, runId: number, jobId: number | null = null) {
  selectCiRun(projectId, runId, jobId);
  openSideView(projectId, "ci");
}
