import { useEffect, useEffectEvent, useState } from "react";
import type { GitCommit } from "@shared/git/types";
import { workdirInput } from "@/foundation/ui/api/workdir";
import { reportFailure } from "@/foundation/ui/kit/ask";
import { useWorkplace } from "@/foundation/ui/workplace/workplaceContext";
import { gitApi } from "@/features/git/ui/api";
import type { GitLogController } from "./useGitLog";

/** 左の一覧で選んだ参照を、ファイルの絞り込みを外した表で表示する */
export function useHistoryRefJump(projectId: number, log: GitLogController, onSelect: (commit: GitCommit) => void) {
  const target = useWorkplace(projectId);
  const [pending, setPending] = useState<{ hash: string } | null>(null);
  const [reveal, setReveal] = useState(0);
  const finish = (commit: GitCommit) => {
    setPending(null);
    onSelect(commit);
    setReveal((n) => n + 1);
  };
  const fail = (error: unknown) => {
    setPending(null);
    reportFailure("履歴の行を開けませんでした")(error);
  };
  const findAndSelect = useEffectEvent((hash: string, signal: AbortSignal) => {
    const found = log.commits?.find((commit) => commit.hash === hash);
    if (found) {
      finish(found);
      return;
    }
    if (log.loading || log.loadingMore || !log.commits) return;
    void gitApi("GET /api/projects/:projectId/git/log-through", workdirInput(target, { hash }), { signal }).then(
      (range) => {
        if (signal.aborted) return;
        const commit = range?.commits.find((row) => row.hash === hash);
        if (!range || !commit) {
          fail(new Error("この作業場所の履歴にコミットが見つかりませんでした。"));
          return;
        }
        log.showRange(range);
        finish(commit);
      },
      (error: unknown) => {
        if (!signal.aborted) fail(error);
      },
    );
  });
  useEffect(() => {
    if (!pending || log.file !== null) return;
    const controller = new AbortController();
    findAndSelect(pending.hash, controller.signal);
    // 読む途中で別の行を選んだり、履歴が取り直されたりしたら、その前の結果で選ばない
    return () => controller.abort();
  }, [pending, projectId, log.file, log.commits, log.loading, log.loadingMore]);
  return { jump: (hash: string) => setPending({ hash }), cancel: () => setPending(null), pending: pending !== null, reveal };
}
