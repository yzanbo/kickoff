// 片付けの欄の、GitHub 側の答えを取りにいく hook。答えは店に覚えず、欄を開いたとき・項目が変わったとき・GitHub 側が変わりうるとき
// （片付けたあと・裏で消し終えたとき・つなぎ直したとき）・もう一度確かめると押したときだけ聞く（通信に時間がかかるので、計画のようにウィンドウへ戻るたびには聞かない。古くても、消す直前にコアが確かめ直す）
import { useCallback, useEffect, useState } from "react";
import { errorMessage } from "@shared/foundation/errors";
import type { ClosingPlan } from "@shared/tasks/closing";
import { tasksApi } from "@/features/tasks/ui/api";
import { onServerEvent, onServerOpen } from "@/foundation/ui/api/events";
import { NO_CHECKS, changesRemote, remoteAskedOf, type RemoteChecks } from "./remoteChecksModel";

const CHECKING: RemoteChecks = { ...NO_CHECKS, checking: true };

export function useRemoteChecks(projectId: number, number: number, plan: ClosingPlan | undefined): { checks: RemoteChecks; recheck: () => void } {
  const [round, setRound] = useState(0);
  const recheck = useCallback(() => setRound((n) => n + 1), []);
  const items = remoteAskedOf(plan);
  // 前の回の答えと見分ける（聞き直している間は、前の答えで消すと選べないようにする）
  const asked = items === "" ? "" : `${round}\n${items}`;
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
  useEffect(
    () =>
      onServerEvent("worktree_cleanup", (e) => {
        if (changesRemote(projectId, plan, e)) recheck();
      }),
    [projectId, plan, recheck],
  );
  // 切れていた間に裏で消し終えていても、その知らせは届いていない
  useEffect(() => onServerOpen(recheck), [recheck]);
  if (asked === "") return { checks: NO_CHECKS, recheck };
  // 項目が変わる前・聞き直す前に聞いた答えは使わない
  return { checks: answer?.asked === asked ? answer.checks : CHECKING, recheck };
}
