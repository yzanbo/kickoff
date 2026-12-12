// ツールパネルの CI で開く実行（PR のチェックの「ログを開く」・CI の失敗の通知・⌘K の CI の実行の行から）
import { writeSetting } from "@/foundation/ui/storage";
import { storage } from "@/features/github/ui/storage";
import { ciSelectedText } from "./ciView";
import { openToolView } from "@/features/projects/ui";

/** CI の画面で開いている実行をそれにする（jobId を渡すと、そのジョブを開く。ツールパネル・チャットの右の欄・別ウィンドウで同じ値） */
export function selectCiRun(projectId: number, runId: number, jobId: number | null = null) {
  writeSetting(storage.settings.ciSelected(projectId), ciSelectedText(runId, jobId));
}

/** ツールパネルの CI で、その実行（とジョブ）を開く（開いているものは設定で共有） */
export function openCiRun(projectId: number, runId: number, jobId: number | null = null) {
  selectCiRun(projectId, runId, jobId);
  openToolView(projectId, "ci");
}
