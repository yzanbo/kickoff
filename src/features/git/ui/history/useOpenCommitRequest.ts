import type { GitCommit } from "@shared/git/types";
import { reportFailure } from "@/foundation/ui/kit/ask";
import { usePendingRequest } from "@/foundation/ui/hooks/usePendingRequest";
import { useWorkplace } from "@/foundation/ui/workplace/workplaceContext";
import { commitInput, gitApi } from "@/features/git/ui/api";
import type { GitLogController } from "./useGitLog";
import type { HistoryDetail } from "./useHistoryDetail";
import { openCommitStep, type OpenCommitRequest } from "./openCommitModel";

/**
 * ツールパネルで頼まれたコミット（AI の open_commit）を選ぶ。頼みはツールパネルがすぐ片付けるので、受け取ったら覚えておき（usePendingRequest）、表を読み終えてから選ぶ。
 * ファイルの履歴の絞り込み・比べる表示は受け取ったときに外す（頼まれたコミットの詳細を出すため）。表にまだないコミットは詳細だけを読んで出す（openCommitStep）
 */
export function useOpenCommitRequest(
  projectId: number,
  request: OpenCommitRequest | undefined,
  { log, detail, selectOne }: { log: GitLogController; detail: HistoryDetail; selectOne: (commit: GitCommit) => void },
) {
  const target = useWorkplace(projectId);
  usePendingRequest(request, {
    data: log.commits,
    onReceive: () => {
      detail.clearFilter();
      detail.closeCompare();
    },
    apply: (want) => {
      const step = openCommitStep(log.commits, want.hash);
      if (step.kind === "wait") return false;
      if (want.path) detail.focusFile(want.hash, want.path);
      if (step.kind === "row") selectOne(step.commit);
      else void gitApi("GET /api/projects/:projectId/git/commits/:hash", commitInput(target, want.hash)).then(selectOne, reportFailure("コミットを開けませんでした"));
      return true;
    },
  });
}
