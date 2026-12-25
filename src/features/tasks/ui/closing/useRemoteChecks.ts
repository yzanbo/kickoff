// 片付けの欄の、GitHub 側の答えを取りにいく hook。答えは店に覚えず、欄を開いたとき・項目が変わったとき・GitHub 側が変わりうるとき
// （片付けたあと・裏で消し終えたとき・つなぎ直したとき）・もう一度確かめると押したときだけ聞く（通信に時間がかかるので、計画のようにウィンドウへ戻るたびには聞かない。古くても、消す直前にコアが確かめ直す）
import { useCallback, useEffect, useState } from "react";
import { errorMessage } from "@shared/foundation/errors";
import type { ClosingPlan } from "@shared/tasks/closing";
import { useQuery } from "@/foundation/ui/query";
import { tasksApi } from "@/features/tasks/ui/api";
import { NO_CHECKS, remoteAskedOf, type RemoteChecks } from "./remoteChecksModel";
import { onRemoteMayChange } from "./remoteRecheck";

const CHECKING: RemoteChecks = { ...NO_CHECKS, checking: true };

export function useRemoteChecks(projectId: number, number: number, plan: ClosingPlan | undefined): { checks: RemoteChecks; recheck: () => void } {
  const [round, setRound] = useState(0);
  const recheck = useCallback(() => setRound((n) => n + 1), []);
  const items = remoteAskedOf(plan);
  // 聞き直す前・項目が変わる前の答えは使わないので、回も鍵に入れる（前の答えで消すと選べないようにする）
  const answer = useQuery(items === "" ? null : ["remoteChecks", projectId, number, round, items], () =>
    tasksApi("GET /api/projects/:projectId/tasks/:number/cleanup/remotes", { params: { projectId, number } }),
  );
  useEffect(() => onRemoteMayChange(projectId, plan, recheck), [projectId, plan, recheck]);
  if (items === "") return { checks: NO_CHECKS, recheck };
  if (answer.error) return { checks: { ...NO_CHECKS, error: errorMessage(answer.error) }, recheck };
  return { checks: answer.data ? { ...NO_CHECKS, results: answer.data } : CHECKING, recheck };
}
