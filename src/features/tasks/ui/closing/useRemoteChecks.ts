// 片付けの欄の、GitHub 側の答えを取りにいく hook。答えは店に覚えず、欄を開いたときと、項目が変わったときだけ聞く（通信に時間がかかるので、計画のように
// ウィンドウへ戻るたびには聞かない。古くても、消す直前にコアが確かめ直す）
import { useEffect, useState } from "react";
import { errorMessage } from "@shared/foundation/errors";
import type { ClosingPlan } from "@shared/tasks/closing";
import { tasksApi } from "@/features/tasks/ui/api";
import { NO_CHECKS, remoteAskedOf, type RemoteChecks } from "./remoteChecksModel";

const CHECKING: RemoteChecks = { ...NO_CHECKS, checking: true };

export function useRemoteChecks(projectId: number, number: number, plan: ClosingPlan | undefined): RemoteChecks {
  const asked = remoteAskedOf(plan);
  const [answer, setAnswer] = useState<{ asked: string; checks: RemoteChecks } | null>(null);
  useEffect(() => {
    if (asked === "") return;
    let current = true;
    const keep = (checks: Partial<RemoteChecks>) => {
      if (current) setAnswer({ asked, checks: { ...NO_CHECKS, ...checks } });
    };
    tasksApi("GET /api/projects/:projectId/tasks/:number/cleanup/remotes", { params: { projectId, number } }).then(
      (results) => keep({ results }),
      (e: unknown) => keep({ error: errorMessage(e) }),
    );
    return () => {
      current = false;
    };
  }, [projectId, number, asked]);
  if (asked === "") return NO_CHECKS;
  // 項目が変わる前に聞いた答えは使わない
  return answer?.asked === asked ? answer.checks : CHECKING;
}
