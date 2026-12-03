import { useEffect, useEffectEvent, useState } from "react";
import type { GitCommit } from "@shared/git/types";
import { reportFailure } from "@/foundation/ui/kit/ask";
import { useWorkplace } from "@/foundation/ui/workplace/workplaceContext";
import { workdirInput } from "@/foundation/ui/api/workdir";
import { gitApi } from "@/features/git/ui/api";
import type { GitLogController } from "./useGitLog";
import type { HistoryDetail } from "./useHistoryDetail";
import { openCommitStep, type OpenCommitRequest } from "./openCommitModel";

/**
 * ツールパネルで頼まれたコミット（AI の open_commit）を選ぶ。頼みはツールパネルがすぐ片付けるので、受け取ったら覚えておき、表を読み終えてから選ぶ。
 * ファイルの履歴の絞り込み・比べる表示は外す（頼まれたコミットの詳細を出すため）。表にまだないコミットは詳細だけを読んで出す（openCommitStep）
 */
export function useOpenCommitRequest(
  projectId: number,
  request: OpenCommitRequest | undefined,
  { log, detail, selectOne }: { log: GitLogController; detail: HistoryDetail; selectOne: (commit: GitCommit) => void },
) {
  const target = useWorkplace(projectId);
  const [pending, setPending] = useState<OpenCommitRequest | null>(null);
  const receive = useEffectEvent((next: OpenCommitRequest) => {
    setPending(next);
    detail.clearFilter();
    detail.closeCompare();
  });
  useEffect(() => {
    if (request) receive(request);
  }, [request]);

  const apply = useEffectEvent((want: OpenCommitRequest) => {
    const step = openCommitStep(log.commits, want.hash);
    if (step.kind === "wait") return;
    setPending(null);
    if (want.path) detail.focusFile(want.hash, want.path);
    if (step.kind === "row") return selectOne(step.commit);
    const input = workdirInput(target);
    void gitApi("GET /api/projects/:projectId/git/commits/:hash", { params: { ...input.params, hash: want.hash }, query: input.query }).then(selectOne, reportFailure("コミットを開けませんでした"));
  });
  useEffect(() => {
    if (pending) apply(pending);
  }, [pending, log.commits]);
}
